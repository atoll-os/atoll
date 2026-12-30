-- Atoll: media with a volume of its own, and the built-in loudspeaker at 100 % under it (65-atoll-media-volume.conf).
--
-- The ringtone's and the alarm's volumes (role-volumes.lua) are multiplied by that of the output they play on. They do
-- not depend on the media volume only when that one is no longer the output's. So on the built-in loudspeaker, what is no
-- call, ringtone or alarm plays through the sink "Multimedia", the media volume is that sink's, and the loudspeaker is
-- at 100 %. Headphones, a car and every other output are as before: media plays on them directly, and their own volume,
-- which WirePlumber keeps for each, is the limit of everything.
--
-- 100 % is for the loudspeaker only while nothing can be loud through it. All of this has to be so:
--  - it is the default output, and the active route of a built-in card is one of the type "speaker"
--  - no call is on: the card has no "Voice Call" profile, no stream has the role of a call, and call-routing.lua says of
--    none that it is an app's call. In a call the loudspeaker has a volume of its own, the one WirePlumber keeps for it
--  - the sink "Multimedia" is there and has its volume, and nothing but the roles' sinks plays on the loudspeaker
--  - somebody controls that sink's volume: a client with the property atoll.media-volume.control (Atoll's shell, while
--    it runs). In a session with another shell the volume keys set the output's volume, so there it stays as it was
-- When one of them ends, the loudspeaker first has its own volume again, and only then does anything play on it directly.
--
-- "Its own volume" is the one from before, which WirePlumber stores: the 100 % is set as a value not to be stored
-- (save = false). Without this script, or without the package, WirePlumber sets the stored one at its next start. It is
-- what the media volume begins with, muted or not, the first time and whenever it was changed outside a call while the
-- loudspeaker was not at 100 %. Somebody who sets the loudspeaker while it is at 100 % (GNOME Settings, pactl) means the
-- media volume: it changes by as much.
--
-- One of the mobile network's highest warnings plays at 100 % into the output (role-volumes.lua), which on headphones or
-- in a car can be nearly silent or muted. So while one is heard, such an output has at least OUTPUT_LEAST, and afterwards
-- what it had, unless somebody changed it meanwhile; what was muted is muted again in any case. That is not full volume:
-- it is at somebody's ears. It is not stored either, so WirePlumber's next start has the volume from before. In a call the
-- volume stays as it is.
--
-- Whose volume the keys are to change is in WirePlumber's own metadata, current.role-based.volume.control: the ringtone's
-- or the alarm's while it sounds, the media volume, or nothing, which is the output's (in a call, on headphones).

cutils = require ("common-utils")
lutils = require ("linking-utils")
log = Log.open_topic ("s-atoll-media-volume")

local MEDIA = "input.loopback.sink.role.multimedia"
local WARNING = "input.loopback.sink.role.emergency"
local OUTPUT_LEAST = 0.4 ^ 3        -- linear; 40 % on PipeWire's scale, -24 dB
local WARNING_END = 1500    -- ms of silence, after which a warning is over; feedbackd plays the sound's file again and again
local CONTROL = "atoll.media-volume.control"
local CALL_ROLES = { communication = true, phone = true }
local QUIET = 700           -- ms without a change, after which volumes are what they are to be
local CHECK = 1500          -- ms after which a step that had no answer is looked at again
local TRIES = 5

state = State ("atoll-media-volume")
stored = state:load ()

raised = nil                -- the loudspeaker at 100 %, from the moment before it is set until its own volume is back
media_set = nil             -- the bound id of the media sink that has had its volume from here
quiet_start = nil           -- the volume the loudspeaker's route was given first, instead of its own (see below)
call_streams = {}           -- session item id of each stream call-routing.lua says is a call's
changed_at = 0
tries = 0
published = nil

nodes_om = cutils.get_object_manager ("node")
devices_om = cutils.get_object_manager ("device")
linkables_om = cutils.get_object_manager ("session-item")

-- volumes: { volumes = { ... }, mute = false }, linear
local function load (key)
  local json = stored [key] and Json.Raw (stored [key])
  local v = json and json:is_object () and json:parse ()
  return v and type (v.volumes) == "table" and #v.volumes > 0 and v or nil
end

local function store (key, v)
  local text = Json.Object { volumes = Json.Array (v.volumes), mute = v.mute }:to_string ()
  if stored [key] ~= text then
    stored [key] = text
    state:save_after_timeout (stored)
  end
end

local function loudest (volumes)
  local max = 0
  for _, v in ipairs (volumes) do
    max = math.max (max, v)
  end
  return max
end

local function near (a, b)
  return math.abs (a - b) <= 0.002 + 0.01 * math.min (a, b)
end

local function same_volume (a, b)
  if #a ~= #b then
    return near (loudest (a), loudest (b))
  end
  for i, v in ipairs (a) do
    if not near (v, b [i]) then
      return false
    end
  end
  return true
end

-- VOLUMES for a sink with COUNT channels
local function for_channels (volumes, count)
  local out = {}
  for i = 1, count do
    out [i] = #volumes == count and volumes [i] or loudest (volumes)
  end
  return out
end

local function volumes_of (props)
  props = props and props.properties
  if props and type (props.channelVolumes) == "table" and #props.channelVolumes > 0 then
    local volumes = {}
    for i, v in ipairs (props.channelVolumes) do
      volumes [i] = v
    end
    return { volumes = volumes, mute = props.mute == true }
  end
end

-- without volumes, or without a mute, that one stays as it is
local function props_pod (id, v)
  local props = { "Spa:Pod:Object:Param:Props", id, mute = v.mute }
  if v.volumes then
    local volumes = { "Spa:Float" }
    for _, x in ipairs (v.volumes) do
      table.insert (volumes, x)
    end
    props.channelVolumes = Pod.Array (volumes)
  end
  return Pod.Object (props)
end

local function by_id (om, id)
  return id and om:lookup { Constraint { "bound-id", "=", id, type = "gobject" } }
end

local function media_node ()
  return nodes_om:lookup { Constraint { "node.name", "=", MEDIA } }
end

local function node_volumes (node)
  for p in node:iterate_params ("Props") do
    local v = volumes_of ({ properties = cutils.parseParam (p, "Props") })
    if v then
      return v
    end
  end
end

local function port_type (route)
  if type (route.info) == "table" then
    for i, key in ipairs (route.info) do
      if key == "port.type" then
        return route.info [i + 1]
      end
    end
  end
end

-- the active output route of the device's profile device
local function active_route (device, profile_device)
  for p in device:iterate_params ("Route") do
    local route = cutils.parseParam (p, "Route")
    if route and route.direction == "Output" and route.device == profile_device then
      return route
    end
  end
end

local function in_voice_profile (device)
  for p in device:iterate_params ("Profile") do
    local profile = cutils.parseParam (p, "Profile")
    if profile and tostring (profile.name):find ("^Voice Call") then
      return true
    end
  end
  return false
end

-- the built-in loudspeaker, if it is what the sink with these properties plays on
local function loudspeaker (props)
  local id, profile_device = tonumber (props ["device.id"]), tonumber (props ["card.profile.device"])
  if props ["device.api"] ~= "alsa" or not id or not profile_device then
    return nil
  end
  local device = by_id (devices_om, id)
  if not device or device.properties ["device.bus"] == "usb" then
    return nil
  end
  local route = active_route (device, profile_device)
  local v = route and volumes_of (route.props)
  if not v or port_type (route) ~= "speaker" then
    return nil
  end
  return {
    device_id = id, profile_device = profile_device, index = route.index, now = v, user_set = route.save == true,
    key = device.properties ["device.name"] .. ":" .. route.name, voice = in_voice_profile (device),
  }
end

local function default_loudspeaker ()
  local id = cutils.getDefaultNode ({ ["media.type"] = "Audio" }, "input")
  local node = id and by_id (nodes_om, id)
  local speaker = node and loudspeaker (node.properties)
  if speaker then
    speaker.node_id = node ["bound-id"]
  end
  return speaker
end

local function same_sink (a, b)
  return a and b and a.device_id == b.device_id and a.profile_device == b.profile_device
end

local function is_raised (props)
  return raised ~= nil and tonumber (props ["device.id"]) == raised.device_id and
      tonumber (props ["card.profile.device"]) == raised.profile_device
end

-- what is the output and no built-in loudspeaker, with its volume now
local function other_output ()
  local id = cutils.getDefaultNode ({ ["media.type"] = "Audio" }, "input")
  local node = id and by_id (nodes_om, id)
  if not node or loudspeaker (node.properties) then
    return nil
  end
  local device_id = tonumber (node.properties ["device.id"])
  local profile_device = tonumber (node.properties ["card.profile.device"])
  local device = by_id (devices_om, device_id)
  local route = device and profile_device and active_route (device, profile_device)
  local v = route and volumes_of (route.props)
  return v and { device_id = device_id, profile_device = profile_device, index = route.index, now = v }
end

local function call_on ()
  if next (call_streams) then
    return true
  end
  for node in streams_om:iterate () do
    if CALL_ROLES [(node.properties ["media.role"] or ""):lower ()] then
      return true
    end
  end
  return false
end

local function controlled ()
  return controls_om:get_n_objects () > 0
end

-- the sink of WirePlumber's smart filter whose output has these properties, such as a phone's own equalizer before its
-- loudspeaker: what plays on the loudspeaker goes through it. nil: no such filter
local function filter_sink (props)
  local group = props ["node.link-group"]
  return group and nodes_om:lookup {
    Constraint { "node.link-group", "=", group, type = "pw" },
    Constraint { "filter.smart", "=", "true", type = "pw" },
    Constraint { "media.class", "=", "Audio/Sink" },
  }
end

-- something else than the roles' sinks plays on the node, or on a filter before it
local function played_on_directly (node_id, depth)
  depth = depth or 0
  for link in links_om:iterate () do
    local p = link.properties
    if tonumber (p ["link.input.node"]) == node_id then
      local from = by_id (nodes_om, tonumber (p ["link.output.node"]))
      if not from then
        return true
      end
      if not (from.properties ["node.name"] or ""):find ("^output%.loopback%.sink%.role%.") then
        local filter = depth < 8 and filter_sink (from.properties)
        if not filter or played_on_directly (filter ["bound-id"], depth + 1) then
          return true
        end
      end
    end
  end
  return false
end

-- a stream plays into the node; the state of a role's sink does not say so, as it runs whenever its output does
local function sounds (node_id)
  for link in links_om:iterate () do
    local p = link.properties
    if tonumber (p ["link.input.node"]) == node_id then
      local from = by_id (nodes_om, tonumber (p ["link.output.node"]))
      if from and from.state == "running" then
        return true
      end
    end
  end
  return false
end

local function rescan (what)
  local source = Plugin.find ("standard-event-source")
  if source then
    source:call ("schedule-rescan", what)
  end
end

local function set_route (at, v, save)
  local device = by_id (devices_om, at.device_id)
  if device then
    device:set_param ("Route", Pod.Object {
      "Spa:Pod:Object:Param:Route", "Route",
      index = at.index, device = at.profile_device, props = props_pod ("Route", v), save = save,
    })
  end
end

local function set_media (node, v)
  local now = node_volumes (node)
  node:set_param ("Props", props_pod ("Props", {
    volumes = for_channels (v.volumes, now and #now.volumes or 2), mute = v.mute
  }))
end

local function media_is (node, v)
  local now = node_volumes (node)
  return now ~= nil and now.mute == v.mute and near (loudest (now.volumes), loudest (v.volumes))
end

local warned = nil          -- the output a warning is heard on; its "own" volume, if it was turned up for it
local warning_end = nil
local warning_check = nil

local function route_now (at)
  local device = by_id (devices_om, at.device_id)
  local route = device and active_route (device, at.profile_device)
  if route and route.index == at.index then
    return route, volumes_of (route.props)
  end
end

-- What WirePlumber knows of a route is a moment old. Somebody who mutes the output right before a warning has done so on
-- the card, and nothing here says it yet: unmuted together with the new volume, that would be lost. So the volume goes
-- first, alone, and what the card then says of the mute is what there was.
local function unmute_for_warning (late)
  local at = warned
  if not at or not at.asked then
    return
  end
  local _, now = route_now (at)
  -- a headset may round what it is given, so nearer to it than to the volume from before is enough
  if not now or not (late or loudest (now.volumes) * 2 > loudest (at.asked) + loudest (at.own.volumes)) then
    return
  end
  if warning_check then
    warning_check:destroy ()
    warning_check = nil
  end
  at.asked = nil
  at.set = now.volumes
  at.lost = now.mute and not at.own.mute    -- WirePlumber has not stored it
  at.own.mute = now.mute
  if now.mute then
    set_route (at, { mute = false }, false)
  end
end

local function warning_over ()
  local at = warned
  unmute_for_warning (true)
  warned = nil
  local route, now = nil, nil
  if at and at.own then
    route, now = route_now (at)
  end
  -- Another route has its own volume, and this one its stored one when it comes back
  if now then
    -- somebody who set another volume keeps it. "save": somebody set something, and WirePlumber stored it with the
    -- volume of the warning. A mute from meanwhile stays, also one that is not known here yet
    local v = { volumes = same_volume (now.volumes, at.set) and at.own.volumes or nil, mute = at.own.mute or nil }
    log:info ("the warning is over: the output has its own volume" .. (v.mute and ", muted" or ""))
    if v.volumes or v.mute then
      set_route (at, v, route.save == true or at.lost)
    end
  end
end

local function warning (on)
  if not on then
    if warned and not warning_end then
      warning_end = Core.timeout_add (WARNING_END, function ()
        warning_end = nil
        warning_over ()
        return false
      end)
    end
    return
  end
  if warning_end then
    warning_end:destroy ()
    warning_end = nil
  end
  local at = other_output ()
  if warned and not (same_sink (at, warned) and at.index == warned.index) then
    warning_over ()
  end
  -- once for each warning: who turns it down then means it
  if at and not warned then
    warned = at
    local low = loudest (at.now.volumes) < OUTPUT_LEAST * 0.999
    if low or at.now.mute then
      log:info ("a warning: the output is turned up")
      at.own = at.now
      at.asked = low and for_channels ({ OUTPUT_LEAST }, #at.now.volumes) or at.now.volumes
      if low then
        set_route (at, { volumes = at.asked }, false)
        warning_check = Core.timeout_add (CHECK, function ()
          warning_check = nil
          unmute_for_warning (true)
          return false
        end)
      else
        unmute_for_warning (true)
      end
    end
  end
end

local evaluate

local pending = nil
local function look_again (ms)
  if pending then
    pending:destroy ()
  end
  pending = Core.timeout_add (math.floor (ms), function ()
    pending = nil
    evaluate ()
    return false
  end)
end

local function done_with_raised ()
  raised = nil
  tries = 0
  changed_at = GLib.get_monotonic_time ()
  rescan ("linking")
  rescan ("media-role-volume")
  look_again (QUIET)
end

local function lower (why)
  if not raised.lowering then
    log:info ("the loudspeaker has its own volume again: " .. why)
    raised.lowering = true
    raised.asked = GLib.get_monotonic_time ()
    tries = 0
    rescan ("media-role-volume")
  end
  -- stored, although it is what is stored: somebody may have set the loudspeaker meanwhile
  set_route (raised, raised.own, true)
end

-- what there is to do now; one step at a time, each looked at when PipeWire has said it is done
evaluate = function ()
  local media = media_node ()
  local speaker = default_loudspeaker ()
  local ms_quiet = (GLib.get_monotonic_time () - changed_at) / 1000

  if raised then
    local device = by_id (devices_om, raised.device_id)
    local route = device and active_route (device, raised.profile_device)
    local now = route and volumes_of (route.props)
    if not now then
      done_with_raised ()
      return
    end
    if route.index ~= raised.index then
      -- headphones on the loudspeaker's own sink: WirePlumber gives them their volume. Until then the sink may be at the
      -- loudspeaker's 100 %, so nothing plays on it directly
      if ms_quiet >= QUIET then
        done_with_raised ()
      else
        look_again (QUIET)
      end
      return
    end
    if raised.lowering then
      if same_volume (now.volumes, raised.own.volumes) and now.mute == raised.own.mute then
        done_with_raised ()
      elseif GLib.get_monotonic_time () - raised.asked > CHECK * 1000 then
        raised.asked = GLib.get_monotonic_time ()
        tries = tries + 1
        if tries <= TRIES then
          lower ("asked again")
        elseif loudest (now.volumes) < 0.98 then
          log:warning ("the loudspeaker does not take its own volume; it has another one")
          done_with_raised ()
          return
        end
        look_again (CHECK)
      else
        look_again (CHECK)
      end
      return
    end
    local why = (not media and "no sink for media") or (not controlled () and "nobody controls the media volume") or
        (not same_sink (speaker, raised) and "not the output any more") or
        (speaker and speaker.voice and "a call") or (call_on () and "a call") or
        (played_on_directly (raised.node_id) and "something plays on it directly")
    if why then
      lower (why)
      look_again (CHECK)
      return
    end
    local up = near (loudest (now.volumes), 1.0) and not now.mute
    if not raised.up then
      if up then
        raised.up = true
        log:info ("the loudspeaker is at 100 %")
        rescan ("media-role-volume")
      elseif GLib.get_monotonic_time () - raised.asked > CHECK * 1000 then
        lower ("it does not take 100 %")
        look_again (CHECK)
      else
        look_again (CHECK)
      end
      return
    end
    if not up and route.save ~= true then
      -- WirePlumber gave it its own volume: headphones went in and out again
      done_with_raised ()
    elseif not up then
      -- somebody set it, and may still be at it (a slider)
      if ms_quiet < QUIET then
        look_again (QUIET - ms_quiet + 10)
        return
      end
      local v = node_volumes (media)
      if v then
        local factor = loudest (now.volumes)
        for i in ipairs (v.volumes) do
          v.volumes [i] = v.volumes [i] * factor
        end
        v.mute = v.mute or now.mute
        store ("media", v)
        set_media (media, v)
      end
      lower ("somebody set it")
      look_again (CHECK)
    end
    return
  end

  if not media then
    media_set = nil
  end
  local first = quiet_start
  if first and (not speaker or speaker.key ~= first.key or speaker.user_set or
      not same_volume (speaker.now.volumes, first.volumes)) then
    first = nil
    -- not before it was set: the card still says the volume from before
    if ms_quiet >= QUIET then
      quiet_start = nil
    end
  end
  if not (speaker and media and controlled ()) or speaker.voice or call_on () then
    if first then
      quiet_start = nil
      set_route (speaker, load (first.key), false)
    end
    return
  end
  if ms_quiet < QUIET then
    look_again (QUIET - ms_quiet + 10)
    return
  end

  -- the media sink's volume first
  local own = load (speaker.key)
  local wanted = load ("media")
  local taken = false
  -- then the loudspeaker does not go to 100 % yet and keeps its mute: media would stay muted after it
  local direct = played_on_directly (speaker.node_id)
  local muted = speaker.now.mute and not direct
  if first and own and wanted then
    log:debug ("the loudspeaker's route starts at media's volume")
  elseif not own or not wanted or not same_volume (own.volumes, speaker.now.volumes) then
    wanted = { volumes = speaker.now.volumes, mute = muted }
    own = { volumes = speaker.now.volumes, mute = false }
    taken = true
  elseif muted and not own.mute then
    wanted.mute = true
    taken = true
  end
  if taken then
    log:info (string.format ("media has the loudspeaker's volume, %.4f%s", loudest (wanted.volumes),
                             wanted.mute and ", muted" or ""))
    store ("media", wanted)
    store (speaker.key, own)
  end
  if taken or media_set ~= media ["bound-id"] then
    media_set = media ["bound-id"]
    set_media (media, wanted)
  end
  if not media_is (media, wanted) then
    tries = tries + 1
    if tries <= TRIES then
      set_media (media, wanted)
      look_again (CHECK)
    else
      log:warning ("the sink for media does not take its volume; the loudspeaker stays as it is")
    end
    return
  end
  if direct then
    tries = tries + 1
    if tries <= TRIES then
      rescan ("linking")
      look_again (CHECK)
    end
    return
  end
  tries = 0
  quiet_start = nil
  raised = speaker
  raised.own = own
  raised.asked = GLib.get_monotonic_time ()
  if taken and speaker.now.mute and not own.mute then
    -- the mute is the media sink's now: it goes from what WirePlumber stores, before the 100 %
    lower ("not muted itself")
  else
    local full = {}
    for i = 1, #speaker.now.volumes do
      full [i] = 1.0
    end
    set_route (raised, { volumes = full, mute = false }, false)
  end
  look_again (CHECK)
end

local function changed ()
  changed_at = GLib.get_monotonic_time ()
  look_again (0)
end

-- where the stream plays, or records from, instead of TARGET; nil: nowhere now
local function through_media (event, om, si, si_props, si_flags, target, call)
  local props = target.properties
  local high = is_raised (props)
  if not high and (call or CALL_ROLES [(si_props ["media.role"] or ""):lower ()] or not controlled () or
      not loudspeaker (props)) then
    return target
  end
  -- a recording of what the phone plays takes the media sink's, which is before its volume, as the loudspeaker's was
  local through = om:lookup { type = "SiLinkable", Constraint { "node.name", "=", MEDIA } }
  if through and lutils.canLink (si_props, through) and lutils.checkPassthroughCompatibility (si, through) then
    log:debug (si, "... through the sink for media")
    si_flags.can_passthrough = false
  elseif high and si_props ["item.node.direction"] == "output" then
    log:info (si, "... not on the loudspeaker while it is at 100 %")
    through = nil
    look_again (0)
  else
    return target
  end
  event:set_data ("target", through)
  return through
end

-- A link to a role's sink stays in the graph after WirePlumber has removed it, until Lua collects it: the stream would
-- play through the sink and on its new output at once. So it is taken away here
local function leave_media (si, si_props, si_flags, target)
  if not si_flags.peer_id or (target and si_flags.peer_id == target.id) or
      cutils.parseBool (si_props ["node.dont-reconnect"]) then
    return
  end
  local link = lutils.lookupLink (si.id, si_flags.peer_id)
  if link and link.properties:get_boolean ("is.role.policy.link") then
    si_flags.peer_id = nil
    lutils.clearPriorityMediaRoleLink (link)
    link:deactivate (Feature.SessionItem.ACTIVE)
    link:remove ()
  end
end

-- Every stream comes by here before it is linked. Nothing plays on a loudspeaker at 100 % directly, not even a call: it
-- goes through the media sink until the loudspeaker has its own volume again.
SimpleEventHook {
  name = "linking/atoll-media-through-its-sink",
  after = { "linking/find-best-target", "linking/atoll-role-sinks-for-their-role", "linking/atoll-call-phone-target",
            "linking/atoll-call-car-target" },
  before = { "linking/get-filter-from-target", "linking/prepare-link" },
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "select-target" },
    },
  },
  execute = function (event)
    local _, om, si, si_props, si_flags, target = lutils:unwrap_select_target_event (event)
    local call = event:get_data ("atoll-call") ~= nil
    if (call_streams [si.id] ~= nil) ~= call then
      call_streams [si.id] = call or nil
      look_again (0)
    end
    if target and cutils.getTargetDirection (si_props) == "input" and
        not (si_props ["node.name"] or ""):find ("^output%.loopback%.sink%.role%.") and not filter_sink (si_props) then
      target = through_media (event, om, si, si_props, si_flags, target, call)
      leave_media (si, si_props, si_flags, target)
    end
  end
}:register ()

SimpleEventHook {
  name = "atoll/media-volume-stream-gone",
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "session-item-removed" },
      Constraint { "event.session-item.interface", "=", "linkable" },
    },
  },
  execute = function (event)
    local id = event:get_subject ().id
    if call_streams [id] then
      call_streams [id] = nil
      changed ()
    end
  end
}:register ()

SimpleEventHook {
  name = "atoll/media-volume-stream-state",
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "node-state-changed" },
      Constraint { "media.class", "=", "Stream/Output/Audio" },
    },
  },
  execute = function () rescan ("media-role-volume") end
}:register ()

SimpleEventHook {
  name = "atoll/media-volume-card-changed",
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "device-params-changed" },
      Constraint { "event.subject.param-id", "c", "Route", "Profile" },
    },
  },
  execute = function (event)
    unmute_for_warning (false)
    -- set in a call, by the keys: the loudspeaker's volume for calls, and not for media
    local speaker = not raised and default_loudspeaker ()
    if speaker and speaker.user_set and (speaker.voice or call_on ()) and load (speaker.key) then
      store (speaker.key, speaker.now)
    end
    changed ()
  end
}:register ()

SimpleEventHook {
  name = "atoll/media-volume-default-output",
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "metadata-changed" },
      Constraint { "metadata.name", "=", "default" },
      Constraint { "event.subject.key", "=", "default.audio.sink" },
    },
  },
  execute = function () changed () end
}:register ()

SimpleEventHook {
  name = "atoll/media-volume-media-sink",
  interests = {
    EventInterest {
      Constraint { "event.type", "c", "node-added", "node-removed", "node-params-changed" },
      Constraint { "node.name", "=", MEDIA },
    },
  },
  execute = function (event)
    if event:get_properties () ["event.type"] == "node-params-changed" then
      local v = media_set and node_volumes (event:get_subject ())
      -- what the shell sets it to; not before it had its volume from here
      if v and raised and raised.up and not raised.lowering then
        store ("media", v)
        return
      end
      look_again (0)
    else
      media_set = nil
      changed ()
    end
  end
}:register ()

-- The headset goes out of a jack whose sink is the loudspeaker's too: music still plays on that sink directly when
-- WirePlumber gives the route its own volume, which can be much louder than media's. It starts at media's if that is
-- lower; it goes to 100 % (or, in a call, to its own) once music plays through the media sink
SimpleEventHook {
  name = "device/atoll-media-volume-first",
  after = "device/apply-route-props",
  before = "device/apply-routes",
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "select-routes" },
    },
  },
  execute = function (event)
    local device = event:get_subject ()
    local selected = event:get_data ("selected-routes")
    local media = load ("media")
    if not selected or not media or not controlled () or device.properties ["device.api"] ~= "alsa" or
        device.properties ["device.bus"] == "usb" or in_voice_profile (device) or call_on () then
      return
    end
    local new = {}
    for device_id, text in pairs (selected) do
      new [device_id] = text
      local index = Json.Raw (text):parse ().index
      for p in device:iterate_params ("EnumRoute") do
        local route = cutils.parseParam (p, "EnumRoute")
        if route and route.index == index and route.direction == "Output" and port_type (route) == "speaker" then
          local key = device.properties ["device.name"] .. ":" .. route.name
          local own = load (key)
          if own then
            local volumes = loudest (media.volumes) < loudest (own.volumes) and
                for_channels (media.volumes, #own.volumes) or own.volumes
            quiet_start = { key = key, volumes = volumes }
            new [device_id] = Json.Object {
              index = index,
              props = Json.Object { mute = own.mute or media.mute, channelVolumes = Json.Array (volumes) },
            }:to_string ()
          end
        end
      end
    end
    event:set_data ("selected-routes", new)
  end
}:register ()

-- instead of WirePlumber's own, which knows nothing of calls and headphones
SimpleEventHook {
  name = "node/atoll-media-role-volume",
  before = "node/rescan-for-media-role-volume",
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "rescan-for-media-role-volume" },
    },
  },
  execute = function (event)
    local speaker = default_loudspeaker ()
    local name, priority = nil, -1
    if not call_on () and not (speaker and speaker.voice) then
      for node in nodes_om:iterate {
        Constraint { "media.class", "=", "Audio/Sink" },
        Constraint { "node.name", "#", "input.loopback.sink.role.*" },
      } do
        local p = tonumber (node.properties ["policy.role-based.priority"]) or 0
        if node.properties ["node.name"] ~= MEDIA and p > priority and sounds (node ["bound-id"]) then
          name, priority = node.properties ["node.name"], p
        end
      end
      if not name and raised and raised.up and not raised.lowering then
        name = MEDIA
      end
    end
    warning (name == WARNING)
    local value = Json.Object { ["name"] = name }:to_string ()
    local metadata = cutils.get_default_metadata_object ()
    if metadata and value ~= published then
      published = value
      metadata:set (0, "current.role-based.volume.control", "Spa:String:JSON", value)
    end
    event:stop_processing ()
  end
}:register ()

-- the object managers are the script's globals: a local one is collected, and its signals stop
streams_om = ObjectManager { Interest { type = "node", Constraint { "media.class", "matches", "Stream/*" } } }
controls_om = ObjectManager { Interest { type = "client", Constraint { CONTROL, "=", "true", type = "pw" } } }
links_om = ObjectManager { Interest { type = "link" } }

local function role_stream (_, node)
  if CALL_ROLES [(node.properties ["media.role"] or ""):lower ()] then
    changed ()
    rescan ("media-role-volume")
  end
end
streams_om:connect ("object-added", role_stream)
streams_om:connect ("object-removed", role_stream)

local function control_changed ()
  log:info (controlled () and "the media volume is controlled" or "nobody controls the media volume")
  changed ()
  rescan ("linking")
end
controls_om:connect ("object-added", control_changed)
controls_om:connect ("object-removed", control_changed)
links_om:connect ("object-removed", function () rescan ("media-role-volume") end)
links_om:connect ("object-added", function (_, link)
  rescan ("media-role-volume")
  if raised then
    look_again (0)
  end
end)

streams_om:activate ()
controls_om:activate ()
links_om:activate ()
