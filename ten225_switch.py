"""Shared validation for the match-winner builder and its published history."""

SUSPEND_AT_OFF_S = 300


def at_off(switch, play):
    """A suspension cannot verify itself. Both clocks are UTC epoch seconds."""
    return switch is not None and play is not None and 0 <= play - switch <= SUSPEND_AT_OFF_S
