/* modemmanager-loc.c: ModemManager's own code for the requests to a QMI modem's location service (LOC) that end with an
 * indication, against a stand-in modem.
 *
 * modemmanager-loc.sh cuts the sections with these requests out of src/mm-shared-qmi.c into loc-sections.c. The
 * stand-in replaces the requests and their answers; the indications are real QMI messages which libqmi parses and
 * emits, as the modem's are. One scenario per run, as a broken one may crash: argv[1] is what is asked for (orbits and
 * xtra: assistance data, the modem knows only this message for it; NAME-set: the scenario starts with the second
 * request, which sets what the first one read), argv[2] what the modem does. Time is the test's own (see the clock),
 * so what comes first does not depend on how busy the machine is, and no run waits. A second in the source is 20 of
 * its ms.
 */
#include <arpa/inet.h>
#include <libqmi-glib.h>
#include <string.h>

/* ---- the clock: it goes on to the next thing that is due as soon as nothing is left to do ---- */
typedef struct { guint64 at; guint id; GSourceFunc f; gpointer data; } Due;
static GList   *dues;                       /* by time, then in the order they were asked for */
static guint64  now;
static guint    running;                    /* the one whose turn it is: it may take itself back, as in GLib */

static gint
due_order (gconstpointer a, gconstpointer b)
{
    const Due *x = a, *y = b;

    return x->at != y->at ? (x->at < y->at ? -1 : 1) : x->id < y->id ? -1 : 1;
}

static guint
later (guint ms, GSourceFunc f, gpointer data)
{
    static guint ids;
    Due         *due = g_new (Due, 1);

    *due = (Due) { now + ms, ++ids, f, data };
    dues = g_list_insert_sorted (dues, due, due_order);
    return due->id;
}

static void
not_later (guint id)
{
    if (id == running) {
        running = 0;
        return;
    }
    for (GList *l = dues; l; l = l->next)
        if (((Due *) l->data)->id == id) {
            g_free (l->data);
            dues = g_list_delete_link (dues, l);
            return;
        }
    g_error ("nothing with the id %u is due", id);
}

static void
run_clock (void)
{
    for (;;) {
        Due *due;

        while (g_main_context_iteration (NULL, FALSE));
        if (!dues)
            return;
        due = dues->data;
        dues = g_list_delete_link (dues, dues);
        now = due->at;
        running = due->id;
        g_assert (due->f (due->data) == G_SOURCE_REMOVE);
        running = 0;
        g_free (due);
    }
}

/* ---- what the section takes from the rest of ModemManager ---- */
typedef GObject MMSharedQmi;
typedef GObject MMIfaceModemLocation;
typedef GObject MMIfaceModem;
typedef GObject MMBaseModem;
typedef struct {
    guint32   loc_assistance_data_max_part_size, loc_assistance_data_max_file_size;
    gchar   **loc_assistance_data_servers;
} Private;
typedef enum { MM_MODEM_LOCATION_ASSISTANCE_DATA_TYPE_NONE, MM_MODEM_LOCATION_ASSISTANCE_DATA_TYPE_XTRA }
    MMModemLocationAssistanceDataType;
#define MM_IFACE_MODEM(o) (o)
#define MM_BASE_MODEM(o) (o)
#define MM_PORT_QMI_FLAG_DEFAULT 0
#define mm_iface_modem_is_3gpp(o) ((o) != NULL)
#define mm_iface_modem_is_cdma(o) ((o) == NULL)
#define mm_base_modem_get_plugin(o) ((o) ? "test" : NULL)
#define mm_parse_supl_address(supl, fqdn, ip, port, error) (*(ip) = 1, *(port) = 2, TRUE)
#define MM_SHARED_QMI(o) (o)
#define MM_CORE_ERROR g_quark_from_static_string ("mm-core-error")
enum { MM_CORE_ERROR_FAILED, MM_CORE_ERROR_ABORTED, MM_CORE_ERROR_TOO_MANY };
#define mm_obj_dbg(self, ...) ((void) (self))

static Private        priv;
static QmiClientLoc  *modem;
static Private       *get_private (MMSharedQmi *self) { return &priv; }

static QmiClient *
mm_shared_qmi_peek_client (MMSharedQmi *self, QmiService service, gint flag, GError **error)
{
    return service == QMI_SERVICE_LOC ? QMI_CLIENT (modem) : NULL;
}

static gboolean
mm_shared_qmi_ensure_client (MMSharedQmi *self, QmiService service, QmiClient **client, GAsyncReadyCallback cb,
                             gpointer data)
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
#define SERVER "http://xtrapath1.xtracloud.net/xtra3grc.bin"

typedef enum {
    ORBITS = 0x0035, SOURCE = 0x0036, UTC_TIME = 0x0038, SET_NMEA = 0x003E, GET_NMEA = 0x003F, SET_SERVER = 0x0042,
    GET_SERVER = 0x0043, SET_MODE = 0x004A, GET_MODE = 0x004B, XTRA = 0x00A7
} Kind;
typedef struct { Kind kind; GAsyncReadyCallback cb; gpointer data; gint error; } Answer;

static const gchar *asked;                 /* argv[1] */
static const gchar *does;                  /* argv[2] */
static Kind         knows;                 /* the one of ORBITS and XTRA */
static guint32      set;                   /* what a SET_ request asked for */
static GByteArray  *got;                   /* the data as it came, part by part */
static guint        parts, open_answers, times;
static gboolean     has_time;

static void
field (QmiMessage *m, guint8 tlv, guint32 a, guint32 b, const gchar *text)
{
    gsize at = qmi_message_tlv_write_init (m, tlv, NULL);

    if (text) {
        g_assert (qmi_message_tlv_write_guint8 (m, 1, NULL));
        g_assert (qmi_message_tlv_write_string (m, 1, text, -1, NULL));
    } else
        g_assert (qmi_message_tlv_write_guint32 (m, QMI_ENDIAN_LITTLE, a, NULL));
    if (b)
        g_assert (qmi_message_tlv_write_guint32 (m, QMI_ENDIAN_LITTLE, b, NULL));
    g_assert (qmi_message_tlv_write_complete (m, at, NULL));
}

static gboolean
indicate (gpointer p)
{
    Kind        kind = GPOINTER_TO_INT (p) & 0xffff;
    guint32     status = GPOINTER_TO_INT (p) >> 16;
    QmiMessage *m = qmi_message_new (QMI_SERVICE_LOC, 1, 1, kind);

    field (m, 0x01, status, 0, NULL);
    if (kind == SOURCE) {
        field (m, 0x10, 1 << 20, 1024, NULL);
        field (m, 0x11, 0, 0, SERVER);
    } else if (kind == GET_SERVER)
        field (m, 0x02, QMI_LOC_SERVER_TYPE_UMTS_SLP, 0, NULL);
    else if (kind == GET_NMEA)
        field (m, 0x10, QMI_LOC_NMEA_TYPE_GGA, 0, NULL);
    else if (kind == GET_MODE)
        field (m, 0x10, QMI_LOC_OPERATION_MODE_MSB, 0, NULL);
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
ask (Kind kind, const GArray *data, guint16 part, GAsyncReadyCallback cb, gpointer user_data)
{
    Answer *a = g_new0 (Answer, 1);
    guint   ind = 0, ans = 0;               /* ms until each */
    gboolean silent = FALSE;
    guint32 status = QMI_LOC_INDICATION_STATUS_SUCCESS;

    a->kind = kind, a->cb = cb, a->data = user_data;
    open_answers++;
    if ((kind == ORBITS || kind == XTRA) && kind != knows) {
        a->error = QMI_PROTOCOL_ERROR_NOT_SUPPORTED;
        later (1, answer, a);
        return;
    }
    parts++;
    if (data) {
        g_assert_cmpuint (part, ==, parts);
        g_byte_array_append (got, (const guint8 *) data->data, data->len);
    }

    if (!strcmp (does, "answer-first") || (g_str_has_suffix (asked, "-set") && parts == 1))
        ind = 10;
    else if (!strcmp (does, "needs-time"))  /* rejects the data after the last part without the time */
        ind = 10, status = has_time || data->len == 1024 ? status : QMI_LOC_INDICATION_STATUS_INVALID_PARAMETER;
    else if (g_str_has_prefix (does, "time-"))
        ind = 10;
    else if (!strcmp (does, "indication-first"))
        ans = 10;
    else if (!strcmp (does, "answer-after-next-part"))
        ans = 35, ind = 1;
    else if (!strcmp (does, "taken-then-refuses"))  /* an error for what the indication said was done */
        ans = 15, ind = 1, a->error = QMI_PROTOCOL_ERROR_INTERNAL;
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
        later (ind, indicate, GUINT_TO_POINTER (kind | status << 16));
    later (ans, answer, a);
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
        later (ind, indicate, GUINT_TO_POINTER (UTC_TIME | status << 16));
    later (ans, answer, a);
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
    ask (ORBITS, d, part, cb, data);
}

static void
inject_xtra (QmiClientLoc *c, QmiMessageLocInjectXtraDataInput *in, guint timeout, GCancellable *x,
             GAsyncReadyCallback cb, gpointer data)
{
    GArray  *d = NULL;
    guint16  part = 0;

    g_assert (qmi_message_loc_inject_xtra_data_input_get_part_data (in, &d, NULL));
    g_assert (qmi_message_loc_inject_xtra_data_input_get_part_number (in, &part, NULL));
    ask (XTRA, d, part, cb, data);
}

static void
set_nmea (QmiClientLoc *c, QmiMessageLocSetNmeaTypesInput *in, guint timeout, GCancellable *x, GAsyncReadyCallback cb,
          gpointer data)
{
    QmiLocNmeaType types = 0;

    g_assert (qmi_message_loc_set_nmea_types_input_get_nmea_types (in, &types, NULL));
    set = types;
    ask (SET_NMEA, NULL, 0, cb, data);
}

static void
set_mode (QmiClientLoc *c, QmiMessageLocSetOperationModeInput *in, guint timeout, GCancellable *x,
          GAsyncReadyCallback cb, gpointer data)
{
    QmiLocOperationMode mode = 0;

    g_assert (qmi_message_loc_set_operation_mode_input_get_operation_mode (in, &mode, NULL));
    set = mode;
    ask (SET_MODE, NULL, 0, cb, data);
}

#define qmi_client_loc_get_predicted_orbits_data_source(c, in, t, x, cb, data) \
    ((void) (c), ask (SOURCE, NULL, 0, cb, data))
#define qmi_client_loc_get_server(c, in, t, x, cb, data) ((void) (c), ask (GET_SERVER, NULL, 0, cb, data))
#define qmi_client_loc_set_server(c, in, t, x, cb, data) ((void) (c), ask (SET_SERVER, NULL, 0, cb, data))
#define qmi_client_loc_get_nmea_types(c, in, t, x, cb, data) ((void) (c), ask (GET_NMEA, NULL, 0, cb, data))
#define qmi_client_loc_get_operation_mode(c, in, t, x, cb, data) ((void) (c), ask (GET_MODE, NULL, 0, cb, data))
#define qmi_client_loc_set_nmea_types set_nmea
#define qmi_client_loc_set_operation_mode set_mode
#define qmi_client_loc_get_predicted_orbits_data_source_finish(c, res, error) request_finish (res, error)
#define qmi_message_loc_get_predicted_orbits_data_source_output_get_result get_result
#define qmi_message_loc_get_predicted_orbits_data_source_output_unref(o) ((void) (o))
#define qmi_client_loc_get_server_finish(c, res, error) request_finish (res, error)
#define qmi_message_loc_get_server_output_get_result get_result
#define qmi_message_loc_get_server_output_unref(o) ((void) (o))
#define qmi_client_loc_set_server_finish(c, res, error) request_finish (res, error)
#define qmi_message_loc_set_server_output_get_result get_result
#define qmi_message_loc_set_server_output_unref(o) ((void) (o))
#define qmi_client_loc_get_nmea_types_finish(c, res, error) request_finish (res, error)
#define qmi_message_loc_get_nmea_types_output_get_result get_result
#define qmi_message_loc_get_nmea_types_output_unref(o) ((void) (o))
#define qmi_client_loc_set_nmea_types_finish(c, res, error) request_finish (res, error)
#define qmi_message_loc_set_nmea_types_output_get_result get_result
#define qmi_message_loc_set_nmea_types_output_unref(o) ((void) (o))
#define qmi_client_loc_get_operation_mode_finish(c, res, error) request_finish (res, error)
#define qmi_message_loc_get_operation_mode_output_get_result get_result
#define qmi_message_loc_get_operation_mode_output_unref(o) ((void) (o))
#define qmi_client_loc_set_operation_mode_finish(c, res, error) request_finish (res, error)
#define qmi_message_loc_set_operation_mode_output_get_result get_result
#define qmi_message_loc_set_operation_mode_output_unref(o) ((void) (o))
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
#define g_timeout_add_seconds(s, f, d) later ((s) * 20, f, d)
#define g_source_remove(id) not_later (id)
#pragma GCC diagnostic ignored "-Wdeprecated-declarations"
/* an "output" is no libqmi object here, so nothing frees it */
#undef g_autoptr
#define g_autoptr(T) g_autoptr_##T
#define g_autoptr_QmiMessageLocGetPredictedOrbitsDataSourceOutput QmiMessageLocGetPredictedOrbitsDataSourceOutput *
#define g_autoptr_QmiMessageLocGetServerOutput QmiMessageLocGetServerOutput *
#define g_autoptr_QmiMessageLocSetServerOutput QmiMessageLocSetServerOutput *
#define g_autoptr_QmiMessageLocGetNmeaTypesOutput QmiMessageLocGetNmeaTypesOutput *
#define g_autoptr_QmiMessageLocSetNmeaTypesOutput QmiMessageLocSetNmeaTypesOutput *
#define g_autoptr_QmiMessageLocGetOperationModeOutput QmiMessageLocGetOperationModeOutput *
#define g_autoptr_QmiMessageLocSetOperationModeOutput QmiMessageLocSetOperationModeOutput *
#define g_autoptr_QmiMessageLocInjectPredictedOrbitsDataOutput QmiMessageLocInjectPredictedOrbitsDataOutput *
#define g_autoptr_QmiMessageLocInjectXtraDataOutput QmiMessageLocInjectXtraDataOutput *
#define g_autoptr_QmiMessageLocInjectUtcTimeOutput QmiMessageLocInjectUtcTimeOutput *
#define g_autoptr_QmiMessageLocSetNmeaTypesInput \
    _GLIB_CLEANUP (qmi_message_loc_set_nmea_types_input_unrefp) QmiMessageLocSetNmeaTypesInput *
#define g_autoptr_QmiMessageLocInjectUtcTimeInput \
    _GLIB_CLEANUP (qmi_message_loc_inject_utc_time_input_unrefp) QmiMessageLocInjectUtcTimeInput *
static inline void qmi_message_loc_set_nmea_types_input_unrefp (QmiMessageLocSetNmeaTypesInput **p)
{ if (*p) qmi_message_loc_set_nmea_types_input_unref (*p); }
static inline void qmi_message_loc_inject_utc_time_input_unrefp (QmiMessageLocInjectUtcTimeInput **p)
{ if (*p) qmi_message_loc_inject_utc_time_input_unref (*p); }
#include "loc-sections.c"

/* ---- the run ---- */
static guint   done;
static gchar  *message;
static gboolean inject;

static void
ready (GObject *self, GAsyncResult *res, gpointer data)
{
    GError *error = NULL;

    if (inject)
        mm_shared_qmi_location_inject_assistance_data_finish (self, res, &error);
    else if (!strcmp (asked, "source")) {
        if (mm_shared_qmi_location_load_supported_assistance_data_finish (self, res, &error))
            g_assert (!strcmp (priv.loc_assistance_data_servers[0], SERVER) &&
                      priv.loc_assistance_data_max_part_size == 1024);
        else
            g_assert (error);
    } else if (!strcmp (asked, "get-server")) {
        gchar *supl = mm_shared_qmi_location_load_supl_server_finish (self, res, &error);
        g_assert (error || supl);
        g_free (supl);
    } else if (!strcmp (asked, "set-server"))
        mm_shared_qmi_location_set_supl_server_finish (self, res, &error);
    else if (g_str_has_prefix (asked, "nmea")) {
        if (setup_required_nmea_traces_finish (self, res, &error))
            g_assert_cmpuint (set, ==, QMI_LOC_NMEA_TYPE_GGA | QMI_LOC_NMEA_TYPE_GSA | QMI_LOC_NMEA_TYPE_GSV);
    } else if (set_gps_operation_mode_finish (self, res, &error))
        g_assert_cmpuint (set, ==, QMI_LOC_OPERATION_MODE_STANDALONE);
    if (error) {
        message = g_strdup (error->message);
        g_error_free (error);
    }
    done++;
}

int
main (int argc, char **argv)
{
    GObject *self = g_object_new (G_TYPE_OBJECT, NULL);
    guint8   data[4 * 1024 + 700];
    gboolean works;

    g_assert (argc == 3);
    g_log_set_always_fatal (G_LOG_LEVEL_CRITICAL | G_LOG_LEVEL_WARNING);
    asked = argv[1];
    inject = !strcmp (asked, "orbits") || !strcmp (asked, "xtra");
    knows = strcmp (asked, "xtra") ? ORBITS : XTRA;
    does = argv[2];
    works = g_str_has_prefix (does, "answer") || strstr (does, "time") || !strcmp (does, "indication-first") ||
            !strcmp (does, "taken-then-refuses");
    for (guint i = 0; i < sizeof data; i++)
        data[i] = (guint8) (i * 7 + i / 256);
    got = g_byte_array_new ();
    modem = g_object_new (QMI_TYPE_CLIENT_LOC, NULL);

    if (inject)
        mm_shared_qmi_location_inject_assistance_data (self, data, sizeof data, ready, NULL);
    else if (!strcmp (asked, "source"))
        mm_shared_qmi_location_load_supported_assistance_data (self, ready, NULL);
    else if (!strcmp (asked, "get-server"))
        mm_shared_qmi_location_load_supl_server (self, ready, NULL);
    else if (!strcmp (asked, "set-server"))
        mm_shared_qmi_location_set_supl_server (self, "192.0.2.1:7275", ready, NULL);
    else if (g_str_has_prefix (asked, "nmea"))
        setup_required_nmea_traces (self, ready, NULL);
    else if (g_str_has_prefix (asked, "mode"))
        set_gps_operation_mode (self, GPS_OPERATION_MODE_STANDALONE, ready, NULL);
    else
        g_error ("nothing called %s", asked);
    run_clock ();

    g_print ("%s", message ? message : done ? "taken" : "no end");
    g_assert_cmpuint (done, ==, 1);
    g_assert_cmpuint (open_answers, ==, 0);
    g_assert_cmpuint (times, <=, 1);
    if (works) {
        g_assert_cmpstr (message, ==, NULL);
        g_assert_cmpuint (parts, ==, inject ? 5 : *asked == 'n' || *asked == 'm' ? 2 : 1);
        g_assert (!inject || (got->len == sizeof data && !memcmp (got->data, data, sizeof data)));
    } else {
        g_assert_cmpstr (message, !=, NULL);
        g_assert_cmpuint (parts, ==, g_str_has_suffix (asked, "-set") ? 2 : 1);
        if (!strcmp (does, "no-indication") || g_str_has_suffix (does, "late") || !strcmp (does, "late-indication"))
            g_assert (strstr (message, "Failed to receive") || strstr (message, "timed out"));
        else
            g_assert (strstr (message, !strcmp (does, "refuses") ? "QMI protocol error" : "general failure"));
    }
    /* nothing may still hold the modem or the caller: no lost task, no handler */
    g_assert_cmpuint (G_OBJECT (modem)->ref_count, ==, 1);
    g_assert_cmpuint (self->ref_count, ==, 1);
    g_object_unref (modem);
    g_object_unref (self);
    g_byte_array_unref (got);
    g_strfreev (priv.loc_assistance_data_servers);
    g_free (message);
    return 0;
}
