export const RELEASE_LOCK_SCRIPT = `
local lockToken = redis.call('GET', KEYS[1])

if lockToken ~= ARGV[1] then
  return 0
end

return redis.call('DEL', KEYS[1])
`;

export const COMPARE_AND_SET_SCRIPT = `
local lockToken = redis.call('GET', KEYS[1])

if lockToken ~= ARGV[1] then
  return 'lock-lost'
end

local currentRaw = redis.call('GET', KEYS[2])
local expectedRaw = ARGV[2]
local nextRaw = ARGV[3]
local heartbeatTtlMs = ARGV[4]
local current = nil

local function hasMatchingHeartbeat(run)
  local heartbeatRaw = redis.call('GET', KEYS[3])

  if not heartbeatRaw then
    return false
  end

  local success, heartbeat = pcall(cjson.decode, heartbeatRaw)

  if not success or type(heartbeat) ~= 'table' then
    return false
  end

  return heartbeat.id == run.id and
         heartbeat.status == run.status and
         heartbeat.executionId == run.executionId and
         heartbeat.ownerInstanceId == run.ownerInstanceId
end

if expectedRaw == '' then
  if currentRaw then
    return 'conflict'
  end
else
  if not currentRaw then
    return 'conflict'
  end

  current = cjson.decode(currentRaw)
  local expected = cjson.decode(expectedRaw)

  if type(current) ~= 'table' then
    return redis.error_reply('Invalid simulation run')
  end

  if current.id ~= expected.id then
    return 'conflict'
  end

  if current.status ~= expected.status then
    return 'conflict'
  end

  if expected.status == 'running' then
    if current.executionId ~= expected.executionId then
      return 'conflict'
    end

    if current.ownerInstanceId ~= expected.ownerInstanceId then
      return 'conflict'
    end
  end
end

if nextRaw == '' then
  redis.call('DEL', KEYS[2], KEYS[3])
else
  local nextRun = cjson.decode(nextRaw)
  local heartbeatRaw = nil
    local renewHeartbeat = false

  if nextRun.status == 'interrupted' and
     current ~= nil and
     current.status == 'running' then
    if hasMatchingHeartbeat(current) then
      return 'conflict'
    end
  end

  if (nextRun.status == 'error' or nextRun.status == 'paused') and
    current ~= nil and
    current.status == 'running' then
    if not hasMatchingHeartbeat(current) then
      return 'conflict'
    end
  end

  if nextRun.status == 'running' then
    if current == nil or current.status == 'paused' then
      heartbeatRaw = cjson.encode({
        id = nextRun.id,
        status = nextRun.status,
        executionId = nextRun.executionId,
        ownerInstanceId = nextRun.ownerInstanceId
      })
    elseif current.status == 'running' then
      if not hasMatchingHeartbeat(current) then
        return 'conflict'
      end

      if nextRun.id ~= current.id or
         nextRun.executionId ~= current.executionId or
         nextRun.ownerInstanceId ~= current.ownerInstanceId then
        return 'conflict'
      end

      renewHeartbeat = nextRun.state.tick > current.state.tick
    end
  end

  redis.call('SET', KEYS[2], nextRaw)

  if heartbeatRaw then
    redis.call('SET', KEYS[3], heartbeatRaw, 'PX', heartbeatTtlMs)
  elseif renewHeartbeat then
    redis.call('PEXPIRE', KEYS[3], heartbeatTtlMs)
  elseif nextRun.status ~= 'running' then
    redis.call('DEL', KEYS[3])
  end
end

return 'applied'
`;

export const RESET_CORRUPT_STATE_SCRIPT = `
local lockToken = redis.call('GET', KEYS[1])

if lockToken ~= ARGV[1] then
  return 'lock-lost'
end

local currentRaw = redis.call('GET', KEYS[2])

if not currentRaw or currentRaw ~= ARGV[2] then
  return 'conflict'
end

redis.call('DEL', KEYS[2], KEYS[3])

return 'applied'
`;
