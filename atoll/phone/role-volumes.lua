-- Atoll: a role's loopback sink (64-atoll-role-volumes.conf) is for the streams of that role alone.
--
-- To WirePlumber such a sink is an output like any other. While the phone has none of its own, which is so for a moment
-- whenever the sound card changes its profile (a call begins or ends), it becomes the default output, and music or a
-- call would play through the ringtone's volume. So it is never the default output, also when somebody picks it from a
-- list of outputs, and a stream without its role does not land there for want of another output.
--
-- Two of them have a volume of which this script says something:
--  - the alarm's is never muted and never below ALARM_LEAST, whoever sets it (the volume keys, a slider, pactl) and
--    whatever was stored: an alarm nobody hears is none. Android has it the same way. 30 % on PipeWire's scale is
--    -31 dB, about the lowest an alarm can be set to there (-30 dB); 15 % would be -49 dB, which nobody hears.
--  - the one for the mobile network's highest warnings is always at 100 %.
-- What the two sinks play to the output is a stream with a volume too, which a mixer can show. That one stays at 100 %.

cutils = require ("common-utils")
lutils = require ("linking-utils")
log = Log.open_topic ("s-atoll-role-volumes")

local ALARM_LEAST = 0.3 ^ 3         -- linear

local function for_roles (props)
  return cutils.parseBool (props ["policy.role-based.target"])
end

-- before every hook that chooses from this list
SimpleEventHook {
  name = "default-nodes/atoll-no-role-sinks",
  before = { "default-nodes/find-selected-default-node", "default-nodes/find-stored-default-node",
             "default-nodes/find-best-default-node" },
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "select-default-node" },
    },
  },
  execute = function (event)
    local nodes = event:get_data ("available-nodes")
    nodes = nodes and nodes:parse ()
    if not nodes then
      return
    end
    local kept = {}
    for _, props in ipairs (nodes) do
      if not for_roles (props) then
        table.insert (kept, Json.Object (props))
      end
    end
    event:set_data ("available-nodes", Json.Array (kept))
  end
}:register ()

-- a target the app or the user named for the stream (has_defined_target) stays
SimpleEventHook {
  name = "linking/atoll-role-sinks-for-their-role",
  after = "linking/find-best-target",
  before = { "linking/atoll-call-phone-target", "linking/get-filter-from-target", "linking/prepare-link" },
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "select-target" },
    },
  },
  execute = function (event)
    local _, _, si, si_props, si_flags, target = lutils:unwrap_select_target_event (event)
    if not target or si_flags.has_defined_target or not for_roles (target.properties) then
      return
    end
    local roles = target.properties ["device.intended-roles"]
    if roles and cutils.arrayContains (Json.Raw (roles):parse (), si_props ["media.role"]) then
      return
    end
    log:info (si, "... not this role's sink: " .. tostring (target.properties ["node.name"]))
    event:set_data ("target", nil)
  end
}:register ()

-- the least volume of a node, and the most
local LIMITS = {
  ["input.loopback.sink.role.alarm"] = { ALARM_LEAST, math.huge },
  ["output.loopback.sink.role.alarm"] = { 1.0, 1.0 },
  ["input.loopback.sink.role.emergency"] = { 1.0, 1.0 },
  ["output.loopback.sink.role.emergency"] = { 1.0, 1.0 },
}

SimpleEventHook {
  name = "node/atoll-role-volume-limits",
  after = "node/restore-stream",
  interests = {
    EventInterest {
      Constraint { "event.type", "c", "node-added", "node-params-changed" },
      Constraint { "node.name", "#", "*put.loopback.sink.role.*" },
    },
  },
  execute = function (event)
    local node = event:get_subject ()
    local limits = LIMITS [node.properties ["node.name"]]
    if not limits then
      return
    end
    local least, most = table.unpack (limits)
    for p in node:iterate_params ("Props") do
      local props = cutils.parseParam (p, "Props")
      local volumes = props and props.channelVolumes
      if type (volumes) == "table" and #volumes > 0 then
        local loudest = 0
        for _, v in ipairs (volumes) do
          loudest = math.max (loudest, v)
        end
        local wrong = loudest < least * 0.999 or loudest > most * 1.001
        if wrong or props.mute == true then
          local new = { "Spa:Float" }
          for _, v in ipairs (volumes) do
            table.insert (new, wrong and least or v)
          end
          log:info (node, string.format ("%s: %.6f%s is not allowed", node.properties ["node.name"], loudest,
                                         props.mute and ", muted," or ""))
          node:set_param ("Props", Pod.Object {
            "Spa:Pod:Object:Param:Props", "Props", mute = false, channelVolumes = Pod.Array (new)
          })
        end
        return
      end
    end
  end
}:register ()
