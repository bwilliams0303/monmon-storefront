// CloudWatch log filter patterns for infra/alerts.ts, kept free of SST globals so they can be
// unit tested.

// What a security event looks like in CloudWatch. src/lib/monitoring/security-log.ts writes
// `{"level":"warn","event":"rate_limited",...}` to stderr. As with application error reports,
// Lambda's text log format puts a timestamp, request id and level in front of the JSON, so a JSON
// filter pattern would not match; a quoted text term matches the exact phrase anywhere in the line.
// (Quotes inside a filter term are escaped with a backslash.) The phrase starts at `"level":"warn"`
// so it cannot match error reports (`"level":"error"`) or other lines that happen to have an
// `event` key.
export const securityEventPattern = `"\\"level\\":\\"warn\\",\\"event\\":\\""`;
