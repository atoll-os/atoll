-- Atoll: a headset that connects takes the sound output.
--
-- WirePlumber remembers every output chosen by hand, and each of them is before one that never was
-- (default-nodes/state-default-nodes.lua). So once the speaker was chosen, a new headset stays silent. This script
-- chooses the headset as a person would, once for each time it connects: the output goes on top of WirePlumber's
-- list. When it leaves, the one below comes back; an output chosen by hand meanwhile stays until the next connect.
--
-- What connects is a device, not an output:
--  - a Bluetooth or USB device that appears, with its first output. A change of its profile (music to hands-free) makes
--    new outputs of the same device, which do not count.
--  - headphones plugged into a jack: the route of a card becomes available. Nothing else of a built-in card counts;
--    a call makes new outputs of it.
-- Outputs only: a headset's microphone as the default source would take it out of its music profile.

cutils = require ("common-utils")
log = Log.open_topic ("s-atoll-headset-output")

-- USB devices that were there when WirePlumber started did not connect: the output from before stays. Bluetooth ones
-- connect after the login, also by themselves.
START = 5 * 1000000
JACKS = { headphones = true, headset = true }

started = GLib.get_monotonic_time ()
fresh = {}      -- device id: connected, its first output is still to come
plugged = {}    -- device id: { route name: its profile devices } of the jacks in use
wanted = {}     -- device id: the profile devices of a jack just plugged in, whose output is still to come

function choose (node)
  local metadata = cutils.get_default_metadata_object ()
  if metadata then
    log:info (node, "connected, takes the output: " .. node.properties ["node.name"])
    metadata:set (0, "default.configured.audio.sink", "Spa:String:JSON",
        Json.Object { ["name"] = node.properties ["node.name"] }:to_string ())
  end
end

-- NODE is the output the device ID is to take now
function takes (id, node)
  if fresh [id] then
    return true
  end
  local device = tonumber (node.properties ["card.profile.device"])
  return wanted [id] ~= nil and device ~= nil and cutils.arrayContains (wanted [id], device)
end

function consider (node)
  local id = tonumber (node.properties ["device.id"])
  if id and takes (id, node) then
    fresh [id] = nil
    wanted [id] = nil
    choose (node)
  end
end

-- the jacks of DEVICE in use
function jacks (device)
  local found = {}
  for p in device:iterate_params ("EnumRoute") do
    local route = cutils.parseParam (p, "EnumRoute")
    if route and route.direction == "Output" and route.available == "yes" and type (route.info) == "table" then
      for i, key in ipairs (route.info) do
        if key == "port.type" and JACKS [route.info [i + 1]] then
          found [route.name] = type (route.devices) == "table" and route.devices or {}
        end
      end
    end
  end
  return found
end

SimpleEventHook {
  name = "atoll/headset-output-device-added",
  interests = {
    EventInterest { Constraint { "event.type", "=", "device-added" } },
  },
  execute = function (event)
    local device = event:get_subject ()
    local id = device ["bound-id"]
    -- all of them: the id of a device that left is used again
    local late = GLib.get_monotonic_time () - started > START
    fresh [id] = device.properties ["device.api"] == "bluez5" or
        (device.properties ["device.bus"] == "usb" and late) or nil
    plugged [id] = jacks (device)
    wanted [id] = nil
  end
}:register ()

SimpleEventHook {
  name = "atoll/headset-output-jack",
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "device-params-changed" },
      Constraint { "event.subject.param-id", "=", "EnumRoute" },
    },
  },
  execute = function (event)
    local device = event:get_subject ()
    local id = device ["bound-id"]
    local before, now = plugged [id] or {}, jacks (device)
    plugged [id] = now
    for name, devices in pairs (now) do
      if not before [name] then
        wanted [id] = devices
      end
    end
    if wanted [id] then
      for linkable in cutils.get_object_manager ("session-item"):iterate {
        type = "SiLinkable",
        Constraint { "media.class", "=", "Audio/Sink" },
      } do
        consider (linkable:get_associated_proxy ("node"))
      end
    end
  end
}:register ()

SimpleEventHook {
  name = "atoll/headset-output-new-output",
  interests = {
    EventInterest {
      Constraint { "event.type", "=", "session-item-added" },
      Constraint { "event.session-item.interface", "=", "linkable" },
      Constraint { "media.class", "=", "Audio/Sink" },
    },
  },
  execute = function (event)
    consider (event:get_subject ():get_associated_proxy ("node"))
  end
}:register ()
