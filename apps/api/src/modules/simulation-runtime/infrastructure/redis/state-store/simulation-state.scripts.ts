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

if expectedRaw == '' then
  if currentRaw then
    return 'conflict'
  end
else
  if not currentRaw then
    return 'conflict'
  end

  local current = cjson.decode(currentRaw)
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
  redis.call('DEL', KEYS[2])
else
  redis.call('SET', KEYS[2], nextRaw)
end

return 'applied'
`;
