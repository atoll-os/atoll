-- Atoll: a role's loopback sink (64-atoll-role-volumes.conf) is for the streams of that role alone.
--
-- To WirePlumber such a sink is an output like any other. While the phone has none of its own, which is so for a moment
-- whenever the sound card changes its profile (a call begins or ends), it becomes the default output, and music or a
-- call would play through the ringtone's volume. So it is never the default output, also when somebody picks it from a
-- list of outputs, and a stream without its role does not land there for want of another output.

cutils = require ("common-utils")
lutils = require ("linking-utils")
log = Log.open_topic ("s-atoll-role-volumes")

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
