/* headset-output-card KEY=VALUE...: a made-up sound card in PipeWire, for headset-output.sh. It has the routes a card
 * with a loudspeaker (profile device 0) and a headphone jack (1) has. A line on stdin is the state of the jack: "yes" or
 * "no"; the end of stdin takes the card away. */
#include <errno.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

#include <pipewire/pipewire.h>
#include <spa/monitor/device.h>
#include <spa/monitor/utils.h>
#include <spa/param/param.h>
#include <spa/param/route.h>
#include <spa/pod/builder.h>

static struct pw_main_loop *loop;
static struct spa_hook_list hooks;
static struct spa_param_info params[] = { { SPA_PARAM_EnumRoute, SPA_PARAM_INFO_READ } };
static int available = SPA_PARAM_AVAILABILITY_no;

static void
emit_info (void)
{
  struct spa_device_info info = SPA_DEVICE_INFO_INIT ();

  info.change_mask = SPA_DEVICE_CHANGE_MASK_PARAMS;
  info.params = params;
  info.n_params = SPA_N_ELEMENTS (params);
  spa_device_emit_info (&hooks, &info);
}

static int
add_listener (void *object, struct spa_hook *listener, const struct spa_device_events *events, void *data)
{
  struct spa_hook_list save;

  spa_hook_list_isolate (&hooks, &save, listener, events, data);
  emit_info ();
  spa_hook_list_join (&hooks, &save);
  return 0;
}

static int
do_sync (void *object, int seq)
{
  spa_device_emit_result (&hooks, seq, 0, 0, NULL);
  return 0;
}

static int
enum_params (void *object, int seq, uint32_t id, uint32_t start, uint32_t max, const struct spa_pod *filter)
{
  static const char *names[] = { "[Out] Speaker", "[Out] Headphones" }, *types[] = { "speaker", "headphones" };
  uint32_t i;

  if (id != SPA_PARAM_EnumRoute)
    return -ENOENT;
  for (i = start; i < 2 && i - start < max; i++) {
    uint8_t buffer[1024];
    struct spa_pod_builder b = SPA_POD_BUILDER_INIT (buffer, sizeof (buffer));
    struct spa_pod_frame f[2];
    struct spa_result_device_params result = { .id = id, .index = i, .next = i + 1 };
    int32_t device = i;

    spa_pod_builder_push_object (&b, &f[0], SPA_TYPE_OBJECT_ParamRoute, id);
    spa_pod_builder_add (&b, SPA_PARAM_ROUTE_index, SPA_POD_Int (i),
                         SPA_PARAM_ROUTE_direction, SPA_POD_Id (SPA_DIRECTION_OUTPUT),
                         SPA_PARAM_ROUTE_name, SPA_POD_String (names[i]),
                         SPA_PARAM_ROUTE_description, SPA_POD_String (names[i]),
                         SPA_PARAM_ROUTE_priority, SPA_POD_Int (100 + i),
                         SPA_PARAM_ROUTE_available, SPA_POD_Id (i ? available : SPA_PARAM_AVAILABILITY_unknown), 0);
    spa_pod_builder_prop (&b, SPA_PARAM_ROUTE_info, 0);
    spa_pod_builder_push_struct (&b, &f[1]);
    spa_pod_builder_int (&b, 1);
    spa_pod_builder_string (&b, "port.type");
    spa_pod_builder_string (&b, types[i]);
    spa_pod_builder_pop (&b, &f[1]);
    spa_pod_builder_prop (&b, SPA_PARAM_ROUTE_devices, 0);
    spa_pod_builder_array (&b, sizeof (int32_t), SPA_TYPE_Int, 1, &device);
    result.param = spa_pod_builder_pop (&b, &f[0]);
    spa_device_emit_result (&hooks, seq, 0, SPA_RESULT_TYPE_DEVICE_PARAMS, &result);
  }
  return 0;
}

static int
set_param (void *object, uint32_t id, uint32_t flags, const struct spa_pod *param)
{
  return -ENOTSUP;
}

static const struct spa_device_methods methods = {
  SPA_VERSION_DEVICE_METHODS,
  .add_listener = add_listener,
  .sync = do_sync,
  .enum_params = enum_params,
  .set_param = set_param,
};

static void
on_stdin (void *data, int fd, uint32_t mask)
{
  char line[16] = "";

  if (read (fd, line, sizeof (line) - 1) <= 0) {
    pw_main_loop_quit (loop);
    return;
  }
  available = strncmp (line, "yes", 3) == 0 ? SPA_PARAM_AVAILABILITY_yes : SPA_PARAM_AVAILABILITY_no;
  params[0].flags ^= SPA_PARAM_INFO_SERIAL;
  emit_info ();
}

int
main (int argc, char **argv)
{
  struct spa_device device;
  struct pw_properties *props;
  struct pw_core *core;
  int i;

  pw_init (&argc, &argv);
  spa_hook_list_init (&hooks);
  device.iface = SPA_INTERFACE_INIT (SPA_TYPE_INTERFACE_Device, SPA_VERSION_DEVICE, &methods, &device);
  props = pw_properties_new (PW_KEY_MEDIA_CLASS, "Audio/Device", NULL);
  for (i = 1; i < argc; i++)
    pw_properties_update_string (props, argv[i], strlen (argv[i]));
  loop = pw_main_loop_new (NULL);
  core = pw_context_connect (pw_context_new (pw_main_loop_get_loop (loop), NULL, 0), NULL, 0);
  if (!core || !pw_core_export (core, SPA_TYPE_INTERFACE_Device, &props->dict, &device, 0)) {
    fprintf (stderr, "no card: %m\n");
    return 1;
  }
  pw_loop_add_io (pw_main_loop_get_loop (loop), 0, SPA_IO_IN | SPA_IO_HUP, false, on_stdin, NULL);
  pw_main_loop_run (loop);
  return 0;
}
