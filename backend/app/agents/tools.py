"""Tool registry shared by the Concierge (Caimex tool loop) AND Gemini Live (browser function calls).

ONE set of tools, ONE set of handlers, so chat and live voice share context and behaviour.
Owner: agents subagent (fills in TOOLS). Voice subagent consumes `declarations()` + `run_tool()`.

    ctx = ToolContext(user_id=..., conversation_id=..., mode="live", source="gemini_live")
    result = await run_tool(ctx, "search_catalog", {"query": "navy suit"})   # emits ui.action etc. itself

Contract for every handler: async (ctx, args) -> dict (JSON-serialisable, never contains floor_price).
Handlers emit their own ui.action / search.results events BEFORE returning (the ghost cursor moves first).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable


@dataclass
class ToolContext:
    user_id: str
    conversation_id: str | None = None
    mode: str = "chat"  # chat | voice | live
    source: str = "caimex"  # caimex | gemini_live
    net: str = "normal"
    extra: dict[str, Any] = field(default_factory=dict)


Handler = Callable[[ToolContext, dict], Awaitable[dict]]


@dataclass
class Tool:
    name: str
    description: str
    parameters: dict  # JSON Schema (object)
    handler: Handler
    tier: str = "read"  # read | propose   (there is no tier that moves money)


TOOLS: dict[str, Tool] = {}


def register(tool: Tool) -> Tool:
    TOOLS[tool.name] = tool
    return tool


def openai_tools() -> list[dict]:
    """Caimex / OpenAI chat-completions `tools=` format."""
    return [{"type": "function", "function": {"name": t.name, "description": t.description, "parameters": t.parameters}} for t in TOOLS.values()]


def declarations() -> list[dict]:
    """Gemini Live `functionDeclarations` format."""
    return [{"name": t.name, "description": t.description, "parameters": t.parameters} for t in TOOLS.values()]


async def run_tool(ctx: ToolContext, name: str, args: dict) -> dict:
    tool = TOOLS.get(name)
    if tool is None:
        return {"error": f"unknown tool {name}"}
    try:
        return await tool.handler(ctx, args or {})
    except Exception as e:  # tools never crash the loop; the model sees the error
        return {"error": str(e)[:300]}
