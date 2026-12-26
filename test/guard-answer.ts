export const shellCallIn = (cwd: string, command: string): string =>
  JSON.stringify({ tool_name: 'Bash', cwd, tool_input: { command } });

export const denialOf = (reason: string) => ({
  hookSpecificOutput: {
    hookEventName: 'PreToolUse',
    permissionDecision: 'deny',
    permissionDecisionReason: reason,
  },
});
