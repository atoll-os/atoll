/* media-volume-card NAME [KIND DESCRIPTION]: a made-up built-in sound card in PipeWire, for media-volume.sh. It treats its routes as
 * PipeWire's own ALSA card does (spa/plugins/alsa/alsa-acp-device.c): a route has a volume and a mute, which are those
 * of the sink of its profile device; what is set with "save" says so when it is read; a new route has the volume the
 * sink had, until somebody sets one. The sinks are null sinks the test makes, with this card's device.id.
 *
 *   profile 0 "HiFi": profile device 0 with the loudspeaker (route 0) or a headset on the same sink (2),
 *                     profile device 1 with the headphones (1), a sink of their own
 *   profile 1 "Voice Call (Earpiece, Mic)": device 0 with the earpiece (3)
 *   profile 2 "Voice Call (Mic, Speaker)": device 0 with the loudspeaker (0)
 *
 * KIND makes it a Bluetooth device's card instead, with the routes and profiles PipeWire gives one
 * (spa/plugins/bluez5/bluez5-device.c, build_route()), all on profile device 0, for outputs-shell.sh:
 *   headset           profile 0 "a2dp-sink" with "headset-output", 1 "headset-head-unit" with "headset-hf-output"
 *   handsfree         a device for calls alone: profile 0 "headset-head-unit" with "handsfree-hf-output"
 *
 * Lines on stdin: "route N", "profile N", "available N 0|1" (whether something is plugged into route N; unknown before).
 * Each volume that is set goes to stdout, with the time in ms. The end of stdin takes the card away. */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

#include <pipewire/pipewire.h>
#include <spa/monitor/device.h>
#include <spa/monitor/utils.h>
#include <spa/param/audio/raw.h>
#include <spa/param/param.h>
#include <spa/param/profile.h>
#include <spa/param/props.h>
#include <spa/param/route.h>
#include <spa/pod/builder.h>
#include <spa/pod/iter.h>
#include <spa/pod/parser.h>

#define MAX_ROUTES 4
#define MAX_NODES 16

struct route { const char *name, *description, *type; int device, priority, profiles; };       /* profiles: a bit each */
struct profile { const char *name; int priority, devices; };
static const struct kind {
  const char *name;
  unsigned n_routes, n_profiles;
  struct route routes[MAX_ROUTES];
  struct profile profiles[3];
} kinds[] = {
  { "built-in", 4, 3, {
    { "[Out] Speaker", "Speaker", "speaker", 0, 100, 1 | 4 },
    { "[Out] Headphones", "Headphones", "headphones", 1, 200, 1 },
    { "[Out] Headset", "Headset", "headset", 0, 50, 1 },
    { "[Out] Earpiece", "Earpiece", "handset", 0, 200, 2 },
  }, { { "HiFi", 100, 2 }, { "Voice Call (Earpiece, Mic)", 2, 1 }, { "Voice Call (Mic, Speaker)", 1, 1 } } },
  { "headset", 2, 2, {
    { "headset-output", "Headphones", "headset", 0, 0, 1 },
    { "headset-hf-output", "Handsfree", "headset", 0, 0, 2 },
  }, { { "a2dp-sink", 16, 1 }, { "headset-head-unit", 1, 1 } } },
  { "handsfree", 1, 1, {
    { "handsfree-hf-output", "Handsfree (HFP)", "handsfree", 0, 0, 1 },
  }, { { "headset-head-unit", 1, 1 } } },
};
static const struct kind *kind = kinds;
static bool
in_profile (int route, int profile)
{
  return kind->routes[route].profiles & 1 << profile;
}
/* the route a profile starts with */
static int
first_route (int profile)
{
  int r = 0;

  while (!in_profile (r, profile))
    r++;
  return r;
}

static struct pw_main_loop *loop;
static struct pw_registry *registry;
static struct spa_hook registry_hook;
static struct spa_hook_list hooks;
enum { ENUM_PROFILE, PROFILE, ENUM_ROUTE, ROUTE, N_PARAMS };
static struct spa_param_info params[N_PARAMS] = {
  { SPA_PARAM_EnumProfile, SPA_PARAM_INFO_READ }, { SPA_PARAM_Profile, SPA_PARAM_INFO_READWRITE },
  { SPA_PARAM_EnumRoute, SPA_PARAM_INFO_READ }, { SPA_PARAM_Route, SPA_PARAM_INFO_READWRITE },
};
static int profile;
static enum spa_param_availability available[MAX_ROUTES];
static struct { int route; float volume; bool mute, save; } devices[2] = { { 0, 1.0f }, { 1, 1.0f } };
static struct { uint32_t id; int device; struct pw_node *proxy; struct spa_hook hook; } nodes[MAX_NODES];
static uint32_t card_id = SPA_ID_INVALID;

static void
emit_info (void)
{
  struct spa_device_info info = SPA_DEVICE_INFO_INIT ();

  info.change_mask = SPA_DEVICE_CHANGE_MASK_PARAMS;
  info.params = params;
  info.n_params = N_PARAMS;
  spa_device_emit_info (&hooks, &info);
}

static void
changed (int which)
{
  params[which].flags ^= SPA_PARAM_INFO_SERIAL;
}

static void
apply (int device)
{
  uint8_t buffer[512];
  struct spa_pod_builder b = SPA_POD_BUILDER_INIT (buffer, sizeof (buffer));
  float volumes[2] = { devices[device].volume, devices[device].volume };
  struct spa_pod *props = spa_pod_builder_add_object (&b, SPA_TYPE_OBJECT_Props, SPA_PARAM_Props,
      SPA_PROP_mute, SPA_POD_Bool (devices[device].mute),
      SPA_PROP_channelVolumes, SPA_POD_Array (sizeof (float), SPA_TYPE_Float, 2, volumes));
  struct timespec now;

  clock_gettime (CLOCK_MONOTONIC, &now);
  printf ("%lld %d %s %.4f %s%s\n", (long long) now.tv_sec * 1000 + now.tv_nsec / 1000000, device,
          kind->routes[devices[device].route].name, devices[device].volume, devices[device].mute ? "muted" : "on",
          devices[device].save ? " save" : "");
  fflush (stdout);
  for (int i = 0; i < MAX_NODES; i++)
    if (nodes[i].proxy && nodes[i].device == device)
      pw_node_set_param (nodes[i].proxy, SPA_PARAM_Props, 0, props);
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

static struct spa_pod *
build_profile (struct spa_pod_builder *b, uint32_t id, int p)
{
  struct spa_pod_frame f[4];

  spa_pod_builder_push_object (b, &f[0], SPA_TYPE_OBJECT_ParamProfile, id);
  spa_pod_builder_add (b, SPA_PARAM_PROFILE_index, SPA_POD_Int (p), SPA_PARAM_PROFILE_name,
      SPA_POD_String (kind->profiles[p].name), SPA_PARAM_PROFILE_description, SPA_POD_String (kind->profiles[p].name),
      SPA_PARAM_PROFILE_priority, SPA_POD_Int (kind->profiles[p].priority),
      SPA_PARAM_PROFILE_available, SPA_POD_Id (SPA_PARAM_AVAILABILITY_unknown), 0);
  spa_pod_builder_prop (b, SPA_PARAM_PROFILE_classes, 0);
  spa_pod_builder_push_struct (b, &f[1]);
  spa_pod_builder_int (b, 1);
  spa_pod_builder_push_struct (b, &f[2]);
  spa_pod_builder_string (b, "Audio/Sink");
  spa_pod_builder_int (b, kind->profiles[p].devices);
  spa_pod_builder_string (b, "card.profile.devices");
  spa_pod_builder_push_array (b, &f[3]);
  for (int i = 0; i < kind->profiles[p].devices; i++)
    spa_pod_builder_int (b, i);
  spa_pod_builder_pop (b, &f[3]);
  spa_pod_builder_pop (b, &f[2]);
  spa_pod_builder_pop (b, &f[1]);
  return spa_pod_builder_pop (b, &f[0]);
}

static struct spa_pod *
build_route (struct spa_pod_builder *b, uint32_t id, int r, int device)
{
  struct spa_pod_frame f[2];

  spa_pod_builder_push_object (b, &f[0], SPA_TYPE_OBJECT_ParamRoute, id);
  spa_pod_builder_add (b, SPA_PARAM_ROUTE_index, SPA_POD_Int (r),
      SPA_PARAM_ROUTE_direction, SPA_POD_Id (SPA_DIRECTION_OUTPUT), SPA_PARAM_ROUTE_name, SPA_POD_String (kind->routes[r].name),
      SPA_PARAM_ROUTE_description, SPA_POD_String (kind->routes[r].description),
      SPA_PARAM_ROUTE_priority, SPA_POD_Int (kind->routes[r].priority),
      SPA_PARAM_ROUTE_available, SPA_POD_Id (available[r]), 0);
  spa_pod_builder_prop (b, SPA_PARAM_ROUTE_info, 0);
  spa_pod_builder_push_struct (b, &f[1]);
  spa_pod_builder_int (b, 1);
  spa_pod_builder_string (b, "port.type");
  spa_pod_builder_string (b, kind->routes[r].type);
  spa_pod_builder_pop (b, &f[1]);
  spa_pod_builder_prop (b, SPA_PARAM_ROUTE_profiles, 0);
  spa_pod_builder_push_array (b, &f[1]);
  for (unsigned p = 0; p < kind->n_profiles; p++)
    if (in_profile (r, p))
      spa_pod_builder_int (b, p);
  spa_pod_builder_pop (b, &f[1]);
  spa_pod_builder_prop (b, SPA_PARAM_ROUTE_devices, 0);
  spa_pod_builder_array (b, sizeof (int32_t), SPA_TYPE_Int, 1, &kind->routes[r].device);
  if (device >= 0) {
    float volumes[2] = { devices[device].volume, devices[device].volume };
    uint32_t map[2] = { SPA_AUDIO_CHANNEL_FL, SPA_AUDIO_CHANNEL_FR };

    spa_pod_builder_add (b, SPA_PARAM_ROUTE_device, SPA_POD_Int (device), 0);
    spa_pod_builder_prop (b, SPA_PARAM_ROUTE_props, 0);
    spa_pod_builder_add_object (b, SPA_TYPE_OBJECT_Props, id, SPA_PROP_mute, SPA_POD_Bool (devices[device].mute),
        SPA_PROP_channelVolumes, SPA_POD_Array (sizeof (float), SPA_TYPE_Float, 2, volumes),
        SPA_PROP_channelMap, SPA_POD_Array (sizeof (uint32_t), SPA_TYPE_Id, 2, map));
    spa_pod_builder_add (b, SPA_PARAM_ROUTE_profile, SPA_POD_Int (profile),
        SPA_PARAM_ROUTE_save, SPA_POD_Bool (devices[device].save), 0);
  }
  return spa_pod_builder_pop (b, &f[0]);
}

static int
enum_params (void *object, int seq, uint32_t id, uint32_t start, uint32_t max, const struct spa_pod *filter)
{
  uint32_t n = 0;

  for (uint32_t i = start; n < max; i++) {
    uint8_t buffer[2048];
    struct spa_pod_builder b = SPA_POD_BUILDER_INIT (buffer, sizeof (buffer));
    struct spa_result_device_params result = { .id = id, .index = i, .next = i + 1 };

    switch (id) {
      case SPA_PARAM_EnumProfile:
        if (i >= kind->n_profiles)
          return 0;
        result.param = build_profile (&b, id, i);
        break;
      case SPA_PARAM_Profile:
        if (i >= 1)
          return 0;
        result.param = build_profile (&b, id, profile);
        break;
      case SPA_PARAM_EnumRoute:
        if (i >= kind->n_routes)
          return 0;
        result.param = build_route (&b, id, i, -1);
        break;
      case SPA_PARAM_Route:
        if (i >= (uint32_t) kind->profiles[profile].devices)
          return 0;
        result.param = build_route (&b, id, devices[i].route, i);
        break;
      default:
        return -ENOENT;
    }
    spa_device_emit_result (&hooks, seq, 0, SPA_RESULT_TYPE_DEVICE_PARAMS, &result);
    n++;
  }
  return 0;
}

static void
set_profile (int p)
{
  if (p == profile)
    return;
  profile = p;
  /* new sinks: nothing of the old volume is left */
  devices[0].route = first_route (p);
  devices[0].volume = devices[1].volume = 0.5f;
  devices[0].mute = devices[1].mute = devices[0].save = devices[1].save = false;
  changed (PROFILE);
  changed (ENUM_ROUTE);
  changed (ROUTE);
  emit_info ();
}

static int
set_param (void *object, uint32_t id, uint32_t flags, const struct spa_pod *param)
{
  int index = -1, device = -1;
  bool save = false;
  const struct spa_pod *props = NULL;

  if (!param)
    return -EINVAL;
  if (id == SPA_PARAM_Profile) {
    if (spa_pod_parse_object (param, SPA_TYPE_OBJECT_ParamProfile, NULL, SPA_PARAM_PROFILE_index, SPA_POD_Int (&index)) < 0
        || index < 0 || (unsigned) index >= kind->n_profiles)
      return -EINVAL;
    set_profile (index);
    return 0;
  }
  if (id != SPA_PARAM_Route)
    return -ENOENT;
  if (spa_pod_parse_object (param, SPA_TYPE_OBJECT_ParamRoute, NULL, SPA_PARAM_ROUTE_index, SPA_POD_Int (&index),
          SPA_PARAM_ROUTE_device, SPA_POD_Int (&device), SPA_PARAM_ROUTE_props, SPA_POD_OPT_Pod (&props),
          SPA_PARAM_ROUTE_save, SPA_POD_OPT_Bool (&save)) < 0
      || index < 0 || (unsigned) index >= kind->n_routes || device < 0 || device >= kind->profiles[profile].devices
      || kind->routes[index].device != device || !in_profile (index, profile))
    return -EINVAL;
  devices[device].route = index;
  devices[device].save = save;
  if (props) {
    struct spa_pod *array = NULL;
    bool mute = devices[device].mute;
    float volumes[8];

    spa_pod_parse_object (props, SPA_TYPE_OBJECT_Props, NULL, SPA_PROP_mute, SPA_POD_OPT_Bool (&mute),
        SPA_PROP_channelVolumes, SPA_POD_OPT_Pod (&array));
    devices[device].mute = mute;
    if (array && spa_pod_copy_array (array, SPA_TYPE_Float, volumes, 8) > 0)
      devices[device].volume = volumes[0];
  }
  apply (device);
  changed (ROUTE);
  emit_info ();
  return 0;
}

static const struct spa_device_methods methods = {
  SPA_VERSION_DEVICE_METHODS,
  .add_listener = add_listener,
  .sync = do_sync,
  .enum_params = enum_params,
  .set_param = set_param,
};

static void
on_node_info (void *data, const struct pw_node_info *info)
{
  int i = (int) (intptr_t) data;
  const char *id = info->props ? spa_dict_lookup (info->props, "device.id") : NULL;
  const char *device = info->props ? spa_dict_lookup (info->props, "card.profile.device") : NULL;

  if (nodes[i].device < 0 && id && device && (uint32_t) atoi (id) == card_id && atoi (device) < 2) {
    nodes[i].device = atoi (device);
    apply (nodes[i].device);
  }
}
static const struct pw_node_events node_events = { PW_VERSION_NODE_EVENTS, .info = on_node_info };

static void
on_global (void *data, uint32_t id, uint32_t permissions, const char *type, uint32_t version, const struct spa_dict *props)
{
  const char *class = props ? spa_dict_lookup (props, PW_KEY_MEDIA_CLASS) : NULL;

  if (strcmp (type, PW_TYPE_INTERFACE_Node) != 0 || !class || strcmp (class, "Audio/Sink") != 0)
    return;
  for (int i = 0; i < MAX_NODES; i++)
    if (!nodes[i].proxy) {
      nodes[i].id = id;
      nodes[i].device = -1;
      nodes[i].proxy = pw_registry_bind (registry, id, type, PW_VERSION_NODE, 0);
      pw_node_add_listener (nodes[i].proxy, &nodes[i].hook, &node_events, (void *) (intptr_t) i);
      return;
    }
}

static void
on_global_remove (void *data, uint32_t id)
{
  for (int i = 0; i < MAX_NODES; i++)
    if (nodes[i].proxy && nodes[i].id == id) {
      spa_hook_remove (&nodes[i].hook);
      pw_proxy_destroy ((struct pw_proxy *) nodes[i].proxy);
      nodes[i].proxy = NULL;
    }
}
static const struct pw_registry_events registry_events = {
  PW_VERSION_REGISTRY_EVENTS, .global = on_global, .global_remove = on_global_remove
};

static void
on_bound (void *data, uint32_t id)
{
  card_id = id;
}
static const struct pw_proxy_events proxy_events = { PW_VERSION_PROXY_EVENTS, .bound = on_bound };

static void
on_stdin (void *data, int fd, uint32_t mask)
{
  char line[64] = "";
  int n, on;

  if (read (fd, line, sizeof (line) - 1) <= 0) {
    pw_main_loop_quit (loop);
    return;
  }
  if (sscanf (line, "route %d", &n) == 1 && n >= 0 && (unsigned) n < kind->n_routes) {
    /* the jack: the port changes, the sink keeps its volume until somebody sets the new route's */
    devices[kind->routes[n].device].route = n;
    devices[kind->routes[n].device].save = false;
    changed (ROUTE);
    emit_info ();
  } else if (sscanf (line, "profile %d", &n) == 1 && n >= 0 && (unsigned) n < kind->n_profiles) {
    set_profile (n);
  } else if (sscanf (line, "available %d %d", &n, &on) == 2 && n >= 0 && (unsigned) n < kind->n_routes) {
    available[n] = on ? SPA_PARAM_AVAILABILITY_yes : SPA_PARAM_AVAILABILITY_no;
    changed (ENUM_ROUTE);
    changed (ROUTE);
    emit_info ();
  }
}

int
main (int argc, char **argv)
{
  struct spa_device device;
  struct pw_properties *props;
  struct pw_core *core;
  struct pw_proxy *proxy;
  static struct spa_hook proxy_hook;

  pw_init (&argc, &argv);
  for (size_t i = 0; argc > 3 && i < SPA_N_ELEMENTS (kinds); i++)
    if (strcmp (kinds[i].name, argv[2]) == 0)
      kind = &kinds[i];
  spa_hook_list_init (&hooks);
  device.iface = SPA_INTERFACE_INIT (SPA_TYPE_INTERFACE_Device, SPA_VERSION_DEVICE, &methods, &device);
  props = pw_properties_new (PW_KEY_MEDIA_CLASS, "Audio/Device", PW_KEY_DEVICE_API, "alsa", "device.bus", "platform",
                             PW_KEY_DEVICE_NAME, argc > 1 ? argv[1] : "card", NULL);
  if (kind != kinds) {
    pw_properties_set (props, PW_KEY_DEVICE_API, "bluez5");
    pw_properties_set (props, "device.bus", "bluetooth");
    pw_properties_set (props, PW_KEY_DEVICE_DESCRIPTION, argv[3]);
  }
  loop = pw_main_loop_new (NULL);
  core = pw_context_connect (pw_context_new (pw_main_loop_get_loop (loop), NULL, 0), NULL, 0);
  proxy = core ? pw_core_export (core, SPA_TYPE_INTERFACE_Device, &props->dict, &device, 0) : NULL;
  if (!proxy) {
    fprintf (stderr, "no card: %m\n");
    return 1;
  }
  pw_proxy_add_listener (proxy, &proxy_hook, &proxy_events, NULL);
  registry = pw_core_get_registry (core, PW_VERSION_REGISTRY, 0);
  pw_registry_add_listener (registry, &registry_hook, &registry_events, NULL);
  pw_loop_add_io (pw_main_loop_get_loop (loop), 0, SPA_IO_IN | SPA_IO_HUP, false, on_stdin, NULL);
  pw_main_loop_run (loop);
  return 0;
}
