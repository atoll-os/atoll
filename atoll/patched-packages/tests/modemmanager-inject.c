/* modemmanager-inject.c: ModemManager's own code for giving assistance data to a QMI modem, against a stand-in modem.
 *
 * modemmanager-inject.sh cuts the "inject assistance data" section out of src/mm-shared-qmi.c into inject-section.c.
 * The stand-in replaces the two requests and their answers; the indications are real QMI messages which libqmi parses
 * and emits, as the modem's are. One scenario per run (argv[1] the message the modem knows, argv[2] what it does), as
 * a broken one may crash. The waits are 20 ms for each second in the source.
 */
#include <libqmi-glib.h>
#include <string.h>

/* ---- what the section takes from the rest of ModemManager ---- */
typedef GObject MMSharedQmi;
typedef GObject MMIfaceModemLocation;
typedef struct { guint32 loc_assistance_data_max_part_size, loc_assistance_data_max_file_size; } Private;
#define MM_SHARED_QMI(o) (o)
#define MM_CORE_ERROR g_quark_from_static_string ("mm-core-error")
enum { MM_CORE_ERROR_FAILED, MM_CORE_ERROR_ABORTED, MM_CORE_ERROR_TOO_MANY };
#define mm_obj_dbg(self, ...) ((void) (self))

static Private        priv;
static QmiClientLoc  *modem;
static Private       *get_private (MMSharedQmi *self) { return &priv; }

static gboolean
mm_shared_qmi_ensure_client (MMSharedQmi *self, QmiService service, QmiClient **client, GAsyncReadyCallback cb, gpointer data)
{
    *client = QMI_CLIENT (modem);
    return TRUE;
}

static gboolean
mm_error_from_qmi_loc_indication_status (QmiLocIndicationStatus status, GError **error)
{
    if (status == QMI_LOC_INDICATION_STATUS_SUCCESS)
        return TRUE;
    g_set_error (error, MM_CORE_ERROR, MM_CORE_ERROR_FAILED, "LOC service: general failure");
    return FALSE;
}

/* ---- the stand-in modem ---- */
typedef enum { ORBITS = 0x0035, XTRA = 0x00A7, UTC_TIME = 0x0038 } Kind;
typedef struct { Kind kind; GAsyncReadyCallback cb; gpointer data; gint error; } Answer;

static const gchar *does;                  /* argv[2] */
static Kind         knows;                 /* argv[1] */
static GByteArray  *got;                   /* the data as it came, part by part */
static guint        parts, open_answers, times;
static gboolean     has_time;

static gboolean
indicate (gpointer p)
{
    Kind        kind = GPOINTER_TO_INT (p) & 0xffff;
    guint32     status = GPOINTER_TO_INT (p) >> 16;
    QmiMessage *m = qmi_message_new (QMI_SERVICE_LOC, 1, 1, kind);
    gsize       at = qmi_message_tlv_write_init (m, 0x01, NULL);

    g_assert (qmi_message_tlv_write_guint32 (m, QMI_ENDIAN_LITTLE, status, NULL));
    g_assert (qmi_message_tlv_write_complete (m, at, NULL));
    g_object_ref (modem);
    QMI_CLIENT_GET_CLASS (modem)->process_indication (QMI_CLIENT (modem), m);
    g_object_unref (modem);
    qmi_message_unref (m);
    return G_SOURCE_REMOVE;
}

static gboolean
answer (gpointer p)
{
    Answer *a = p;

    open_answers--;
    a->cb (G_OBJECT (modem), (GAsyncResult *) a, a->data);
    g_free (a);
    return G_SOURCE_REMOVE;
}

static void
request (Kind kind, const GArray *data, guint16 part, GAsyncReadyCallback cb, gpointer user_data)
{
    Answer *a = g_new0 (Answer, 1);
    guint   ind = 0, ans = 0;               /* ms until each */
    gboolean silent = FALSE;
    guint32 status = QMI_LOC_INDICATION_STATUS_SUCCESS;

    a->kind = kind, a->cb = cb, a->data = user_data;
    open_answers++;
    if (kind != knows) {
        a->error = QMI_PROTOCOL_ERROR_NOT_SUPPORTED;
        g_timeout_add (1, answer, a);
        return;
    }
    g_assert_cmpuint (part, ==, ++parts);
    g_byte_array_append (got, (const guint8 *) data->data, data->len);

    if (!strcmp (does, "answer-first"))
        ind = 10;
    else if (!strcmp (does, "needs-time"))  /* rejects the data after the last part without the time */
        ind = 10, status = has_time || data->len == 1024 ? status : QMI_LOC_INDICATION_STATUS_INVALID_PARAMETER;
    else if (g_str_has_prefix (does, "time-"))
        ind = 10;
    else if (!strcmp (does, "indication-first"))
        ans = 10;
    else if (!strcmp (does, "answer-after-next-part"))
        ans = 35, ind = 1;
    else if (!strcmp (does, "no-indication"))
        silent = TRUE;
    else if (!strcmp (does, "late-indication"))
        ind = 260;
    else if (!strcmp (does, "both-late"))
        ind = 260, ans = 300;
    else if (!strcmp (does, "refuses"))
        silent = TRUE, a->error = QMI_PROTOCOL_ERROR_INTERNAL;
    else if (!strcmp (does, "fails"))
        ind = 10, status = QMI_LOC_INDICATION_STATUS_GENERAL_FAILURE;
    else if (!strcmp (does, "fails-then-answers"))
        ans = 10, status = QMI_LOC_INDICATION_STATUS_GENERAL_FAILURE;
    else if (!strcmp (does, "fails-then-refuses"))
        ans = 10, status = QMI_LOC_INDICATION_STATUS_GENERAL_FAILURE, a->error = QMI_PROTOCOL_ERROR_INTERNAL;
    else
        g_error ("no scenario %s", does);

    if (!silent)
        g_timeout_add (ind, indicate, GUINT_TO_POINTER (kind | status << 16));
    g_timeout_add (ans, answer, a);
}

/* unused without 0024 */
static G_GNUC_UNUSED void
inject_time (QmiClientLoc *c, QmiMessageLocInjectUtcTimeInput *in, guint timeout, GCancellable *x,
             GAsyncReadyCallback cb, gpointer data)
{
    Answer *a = g_new0 (Answer, 1);
    guint   ind = 10, ans = 0;
    guint64 utc = 0;
    guint32 status = QMI_LOC_INDICATION_STATUS_SUCCESS;

    g_assert (qmi_message_loc_inject_utc_time_input_get_utc_time (in, &utc, NULL));
    g_assert_cmpint (ABS ((gint64) utc - g_get_real_time () / 1000), <, 5000);
    g_assert_cmpuint (parts, ==, 0);
    times++;
    a->kind = UTC_TIME, a->cb = cb, a->data = data;
    open_answers++;
    if (!strcmp (does, "time-refused"))
        ind = 0, a->error = QMI_PROTOCOL_ERROR_NOT_SUPPORTED;
    else if (!strcmp (does, "time-fails"))
        status = QMI_LOC_INDICATION_STATUS_GENERAL_FAILURE;
    else if (!strcmp (does, "time-unanswered"))
        ind = 0;
    else if (!strcmp (does, "time-indication-first"))
        ind = 1, ans = 10;
    else if (!strcmp (does, "time-refused-late"))   /* when the data is already on its way */
        ind = 1, ans = 15, a->error = QMI_PROTOCOL_ERROR_INTERNAL;
    has_time = ind && !status;
    if (ind)
        g_timeout_add (ind, indicate, GUINT_TO_POINTER (UTC_TIME | status << 16));
    g_timeout_add (ans, answer, a);
}

static gpointer
request_finish (GAsyncResult *res, GError **error)
{
    return res;                             /* the "output" is the answer itself */
}

static gboolean
get_result (gpointer output, GError **error)
{
    Answer *a = output;

    if (!a->error)
        return TRUE;
    g_set_error (error, QMI_PROTOCOL_ERROR, a->error, "QMI protocol error (%d)", a->error);
    return FALSE;
}

static void
inject_orbits (QmiClientLoc *c, QmiMessageLocInjectPredictedOrbitsDataInput *in, guint timeout, GCancellable *x,
               GAsyncReadyCallback cb, gpointer data)
{
    GArray  *d = NULL;
    guint16  part = 0;

    g_assert (qmi_message_loc_inject_predicted_orbits_data_input_get_part_data (in, &d, NULL));
    g_assert (qmi_message_loc_inject_predicted_orbits_data_input_get_part_number (in, &part, NULL));
    request (ORBITS, d, part, cb, data);
}

static void
inject_xtra (QmiClientLoc *c, QmiMessageLocInjectXtraDataInput *in, guint timeout, GCancellable *x,
             GAsyncReadyCallback cb, gpointer data)
{
    GArray  *d = NULL;
    guint16  part = 0;

    g_assert (qmi_message_loc_inject_xtra_data_input_get_part_data (in, &d, NULL));
    g_assert (qmi_message_loc_inject_xtra_data_input_get_part_number (in, &part, NULL));
    request (XTRA, d, part, cb, data);
}

#define qmi_client_loc_inject_predicted_orbits_data inject_orbits
#define qmi_client_loc_inject_xtra_data inject_xtra
#define qmi_client_loc_inject_utc_time inject_time
#define qmi_client_loc_inject_utc_time_finish(c, res, error) request_finish (res, error)
#define qmi_message_loc_inject_utc_time_output_get_result get_result
#define qmi_message_loc_inject_utc_time_output_unref(o) ((void) (o))
#define qmi_client_loc_inject_predicted_orbits_data_finish(c, res, error) request_finish (res, error)
#define qmi_client_loc_inject_xtra_data_finish(c, res, error) request_finish (res, error)
#define qmi_message_loc_inject_predicted_orbits_data_output_get_result get_result
#define qmi_message_loc_inject_xtra_data_output_get_result get_result
#define qmi_message_loc_inject_predicted_orbits_data_output_unref(o) ((void) (o))
#define qmi_message_loc_inject_xtra_data_output_unref(o) ((void) (o))
#define g_timeout_add_seconds(s, f, d) g_timeout_add ((s) * 20, f, d)
#pragma GCC diagnostic ignored "-Wdeprecated-declarations"
#include "inject-section.c"

/* ---- the run ---- */
static guint   done;
static gchar  *message;

static void
ready (GObject *self, GAsyncResult *res, gpointer data)
{
    GError *error = NULL;

    if (!mm_shared_qmi_location_inject_assistance_data_finish (self, res, &error)) {
        message = g_strdup (error->message);
        g_error_free (error);
    }
    done++;
}

static gboolean stop (gpointer loop) { g_main_loop_quit (loop); return G_SOURCE_REMOVE; }

int
main (int argc, char **argv)
{
    GMainLoop *loop = g_main_loop_new (NULL, FALSE);
    GObject   *self = g_object_new (G_TYPE_OBJECT, NULL);
    guint8     data[4 * 1024 + 700];
    gboolean   works;

    g_assert (argc == 3);
    g_log_set_always_fatal (G_LOG_LEVEL_CRITICAL | G_LOG_LEVEL_WARNING);
    knows = strcmp (argv[1], "xtra") ? ORBITS : XTRA;
    does = argv[2];
    works = g_str_has_prefix (does, "answer") || strstr (does, "time") || !strcmp (does, "indication-first");
    for (guint i = 0; i < sizeof data; i++)
        data[i] = (guint8) (i * 7 + i / 256);
    got = g_byte_array_new ();
    modem = g_object_new (QMI_TYPE_CLIENT_LOC, NULL);

    mm_shared_qmi_location_inject_assistance_data (self, data, sizeof data, ready, NULL);
    g_timeout_add (900, stop, loop);        /* longer than every scenario */
    g_main_loop_run (loop);

    g_print ("%s", message ? message : done ? "taken" : "no end");
    g_assert_cmpuint (done, ==, 1);
    g_assert_cmpuint (open_answers, ==, 0);
    g_assert_cmpuint (times, <=, 1);
    if (works) {
        g_assert_cmpstr (message, ==, NULL);
        g_assert_cmpuint (parts, ==, 5);
        g_assert (got->len == sizeof data && !memcmp (got->data, data, sizeof data));
    } else {
        g_assert_cmpstr (message, !=, NULL);
        g_assert_cmpuint (parts, ==, 1);
        if (!strcmp (does, "no-indication") || g_str_has_suffix (does, "late") || !strcmp (does, "late-indication"))
            g_assert (strstr (message, "Failed to receive indication"));
        else
            g_assert (strstr (message, !strcmp (does, "refuses") ? "QMI protocol error" : "general failure"));
    }
    /* nothing may still hold the modem or the caller: no lost task, no handler */
    g_assert_cmpuint (G_OBJECT (modem)->ref_count, ==, 1);
    g_assert_cmpuint (self->ref_count, ==, 1);
    g_object_unref (modem);
    g_object_unref (self);
    g_byte_array_unref (got);
    g_main_loop_unref (loop);
    g_free (message);
    return 0;
}
