#!/usr/bin/env python3
"""Tailwind v4 utility classes -> plain CSS, for bilalgursen/liquid-glass.

Usage:
    python3 scripts/generate-liquid-glass-utils.py [<input dir> ...] \
        -o src/components/liquid-glass/liquid-glass-utils.css

With no input dirs, scans src/components/liquid-glass (relative to the
repository root, i.e. the parent of this script's directory).

What it scans
--------------
Every .tsx/.ts file under the input dirs. String literals and template
literals are collected; string literals inside ``${...}`` interpolations
are collected recursively as their own literals (at runtime they become
part of the class list, e.g. ``${cond ? '-right-px' : 'right-0'}``), and a
literal is treated as a class list only when every whitespace-separated
token looks like a Tailwind utility. This deliberately covers more than
bare ``className="..."`` attributes: upstream stores most of its class
lists in module-level const strings (``TILE``, ``FALLBACK``, ``PILL``,
...) and interpolates them into className, so scanning only className
attributes would miss most of the stylesheet. Literals that are clearly
not class lists (CSS/GLSL blocks, SVG paths, prose, JS strings) are
rejected by the token-shape check and never reported as unknown.

Rules of the translation (see the task spec):
  * One global class selector per utility token (Tailwind utilities are
    global; Dialog/Toast/Popover render through React Portals under
    <body>, so no ancestor scoping is possible). Class names are escaped
    per CSS syntax (``.h-\\[22px\\]``, ``.bg-black\\/\\[0\\.05\\]`` ...).
  * No global preflight: this file contains no element-selector resets.
  * Spacing scale is 0.25rem per unit.
  * ``dark:`` variants are DISCARDED (the site is light-theme-only; the
    user-facing white theme is final). The report states how many.
  * A trailing ``!`` becomes ``!important``.
  * Underscores inside arbitrary values are restored to spaces, and
    missing whitespace around binary ``-``/``+`` inside calc()/min()/
    max() is repaired (``calc(100%-2rem)`` -> ``calc(100% - 2rem)``);
    identifier hyphens (``ease-out``, ``var(--x-y)``) are left alone.
  * ``bg-<color>/<n>`` style opacity uses
    ``color-mix(in oklab, <color> <n>%, transparent)``.
  * ``ring-*``/``ring-<color>`` are approximated with
    ``box-shadow: 0 0 0 <width> var(--tw-ring-color, currentColor)``.
  * Bare ``group`` / ``group/<name>`` and ``t-reel*`` marker tokens
    produce no rule (they are markers; t-reel layout is defined inline
    in glass-counter.tsx) and are not reported as unknown.
  * ``${...}`` fragments and other JS expression debris
    (``rows.length``, ``sideOffset``, ``undefined``, ``&&``, ...) never
    reach the translator; single-word JS strings (event names, CSS
    property names passed to ``write()``, ``Pick<>`` keys, WAAPI
    keyframe fragments such as ``scale(0)``) are skipped silently.

Determinism: rules are sorted by (media wrapper, variant count,
selector); re-running the generator on unchanged inputs reproduces the
output byte-for-byte.

Exit code is 0 even when unknown tokens or name collisions are found;
both are reported on stdout for a human to decide on. Collisions are
checked against every self-authored .css file under src/ (the generated
file itself excluded).
"""

from __future__ import annotations

import argparse
import pathlib
import re
import sys
from collections import Counter

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEFAULT_INPUT = ROOT / "src" / "components" / "liquid-glass"
DEFAULT_OUTPUT = DEFAULT_INPUT / "liquid-glass-utils.css"

# ---------------------------------------------------------------------------
# Colour palette (Tailwind v4 defaults for the hues upstream uses)
# ---------------------------------------------------------------------------

PALETTE = {
    "white": "#ffffff",
    "black": "#000000",
    "current": "currentColor",
    "transparent": "transparent",
    "inherit": "inherit",
    "neutral-100": "#f5f5f5",
    "neutral-200": "#e5e5e5",
    "neutral-300": "#d4d4d4",
    "neutral-400": "#a3a3a3",
    "neutral-500": "#737373",
    "neutral-600": "#525252",
    "neutral-700": "#404040",
    "neutral-800": "#262626",
    "neutral-900": "#171717",
    "red-400": "#f87171",
    "red-600": "#dc2626",
    "blue-500": "#3b82f6",
    "blue-600": "#2563eb",
    "sky-500": "#0ea5e9",
}

# ---------------------------------------------------------------------------
# Token-shape check (decides whether a string literal is a class list)
# ---------------------------------------------------------------------------

UTIL_PREFIXES = (
    "flex-", "grid-", "block", "inline-", "relative", "absolute", "fixed",
    "sticky", "static", "inset-", "top-", "left-", "right-", "bottom-",
    "start-", "end-", "z-", "m-", "mx-", "my-", "mt-", "mr-", "mb-", "ml-",
    "ms-", "me-", "p-", "px-", "py-", "pt-", "pr-", "pb-", "pl-", "ps-",
    "pe-", "gap-", "space-", "w-", "h-", "size-", "min-w-", "max-w-",
    "min-h-", "max-h-", "text-", "bg-", "border", "rounded", "shadow",
    "opacity", "overflow", "truncate", "cursor", "select-", "touch-",
    "pointer-events", "sr-only", "invisible", "visible", "outline",
    "ring", "font-", "leading", "tracking", "whitespace", "transition",
    "duration", "delay", "ease", "animate", "transform", "translate",
    "scale", "rotate", "skew", "origin", "place-", "justify", "items-",
    "content-", "self-", "shrink", "grow", "basis", "order", "col-",
    "row-", "aspect", "object-", "backdrop-", "filter", "blur",
    "brightness", "contrast", "saturate", "hue-", "invert", "sepia",
    "grayscale", "caret", "appearance", "box-", "isolate", "overscroll",
    "tabular", "antialiased", "underline", "decoration", "list-",
    "table", "caption", "divide", "fill-", "stroke-", "will-change",
    "backface", "perspective", "resize", "snap-", "columns", "break-",
    "auto-cols", "auto-rows", "grid-flow", "grid-cols", "grid-rows",
    "accent-", "scroll-", "indent-", "align-", "float-", "clear-",
    "line-clamp", "supports-", "@container", "@max-", "@min-",
)

BARE_UTILS = {
    "flex", "grid", "block", "hidden", "inline-flex", "inline-grid",
    "inline-block", "inline", "relative", "absolute", "fixed", "sticky",
    "static", "truncate", "sr-only", "invisible", "visible", "isolate",
    "select-none", "select-text", "select-all", "select-auto",
    "touch-none", "touch-auto", "touch-pan-x", "touch-pan-y",
    "touch-manipulation", "pointer-events-none", "pointer-events-auto",
    "overflow-hidden", "overflow-visible", "overflow-auto",
    "overflow-scroll", "overflow-x-auto", "overflow-y-auto",
    "overflow-x-hidden", "overflow-y-hidden", "overscroll-contain",
    "overscroll-auto", "overscroll-none", "whitespace-nowrap",
    "whitespace-pre", "whitespace-normal", "whitespace-pre-wrap",
    "whitespace-pre-line", "whitespace-break-spaces", "outline-none",
    "appearance-none", "caret-transparent", "box-content", "box-border",
    "place-items-center", "flex-1", "flex-col", "flex-row",
    "flex-wrap", "flex-nowrap", "shrink-0", "shrink", "grow",
    "min-w-0", "font-medium", "font-semibold", "font-normal",
    "font-bold", "text-center", "text-left", "text-right",
    "text-pretty", "text-balance", "tabular-nums", "uppercase",
    "lowercase", "capitalize", "normal-case", "italic", "not-italic",
    "underline", "line-through", "no-underline", "antialiased",
    "subpixel-antialiased", "border-0", "border", "outline-0",
    "contents", "flow-root", "transform", "transition-none",
    "transition-all", "transition-colors", "transition-opacity",
    "transition-shadow", "transition-transform", "animate-none",
    "animate-spin", "animate-ping", "animate-pulse", "animate-bounce",
    "cursor-pointer", "cursor-default", "cursor-grab",
    "cursor-grabbing", "cursor-not-allowed", "cursor-wait",
    "cursor-text", "cursor-move", "cursor-help", "resize",
    "resize-none", "resize-y", "resize-x", "border-solid",
    "table-auto", "table-fixed", "list-none", "list-disc",
    "list-decimal", "bg-clip-text", "bg-fixed", "bg-local",
    "bg-scroll", "@container", "container", "blur", "scale",
}

MARKER_RE = re.compile(r"^(group(/[-\w]+)?|t-reel(-[-\w]+)?)$")

# Single-word JS strings that look like utilities but are not classes in
# this codebase (verified by grep): event names ('resize', 'blur',
# 'transitionrun'), CSS property names passed to write() ('opacity',
# 'scale', 'transform-origin', 'border-radius'), a Pick<> key
# ('container'), a clear() reason ('clear-press'), an object-fit value
# ('scale-down'). Only skipped when the whole literal is that one word.
JS_SINGLETON_SKIP = {
    "blur", "resize", "container", "opacity", "scale",
    "transform-origin", "border-radius", "clear-press",
    "transitionrun", "scale-down",
}

def split_top_level(text, sep):
    """Split `text` on `sep` occurring at [...] depth 0."""
    parts, depth, cur = [], 0, ""
    for ch in text:
        if ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
        if ch == sep and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    parts.append(cur)
    return parts


def _core_of(token):
    """The utility part of a token (last ':'-segment at depth 0)."""
    return split_top_level(token, ":")[-1]


def is_js_fragment(token):
    """True for WAAPI/JS debris such as ``scale(0)`` / ``translateY(0px)``.

    A '(' at [...] depth 0 is only legitimate in the v4 var shorthand
    (``h-(--x)``, ``bg-white/(--x)``, ``bg-[#282828]/(--x)``); anything
    else is JS, not a class.
    """
    core = _core_of(token).rstrip("!")
    core = core.lstrip("-")
    if "(" not in core:
        return False
    if re.search(r"/\(--[-\w]+\)$", core):
        return False
    if re.search(r"-\(--[-\w]+\)$", core):
        return False
    # '(' inside [...] is an arbitrary value, not a fragment.
    depth = 0
    for ch in core:
        if ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
        elif ch == "(" and depth == 0:
            return True
    return False


def strong_util(token):
    """Does this token have the shape of a Tailwind utility?"""
    if MARKER_RE.match(token):
        return True
    core = _core_of(token).rstrip("!").lstrip("-")
    if core in BARE_UTILS:
        return True
    if core.startswith("[") and ":" in core:
        return True  # arbitrary property [prop:value]
    if core.startswith("group/") or core.startswith("group-"):
        return True
    if any(core.startswith(p) for p in UTIL_PREFIXES):
        return True
    if re.match(r"^[a-z][\w-]*-\[", core):
        return True
    if re.match(r"^[a-z][\w-]*-\(.+\)$", core):
        return True
    return False


def token_plausible(token):
    return is_js_fragment(token) or strong_util(token)


# ---------------------------------------------------------------------------
# Literal extraction
# ---------------------------------------------------------------------------

def _string_end(text, i):
    """Return the index just past the closing quote of the string at `i`.

    Backtick strings may contain nested ``${...}`` interpolations; those
    are skipped as balanced brace groups so a '}' inside one never ends
    an enclosing interpolation early.
    """
    q, n = text[i], len(text)
    i += 1
    while i < n:
        c = text[i]
        if c == "\\":
            i += 2
            continue
        if q == "`" and text[i:i + 2] == "${":
            i = _interp_end(text, i + 2)
            continue
        if c == q:
            return i + 1
        if q != "`" and c == "\n":
            return i
        i += 1
    return i


def _interp_end(text, i):
    """Return the index just past the '}' matching the '${' at ``i - 2``.

    Quoted strings inside the interpolation are skipped whole, so
    braces inside them (e.g. in a nested template literal) do not
    disturb the brace depth count.
    """
    depth, n = 1, len(text)
    while i < n and depth:
        c = text[i]
        if c == "\\":
            i += 2
            continue
        if c in "\"'`":
            i = _string_end(text, i)
            continue
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
        i += 1
    return i


def extract_literals(text):
    """Yield the contents of every string/template literal in `text`.

    ``//`` and ``/* */`` comments are skipped (outside strings only);
    ``${...}`` interpolations inside template literals are scanned
    recursively: any string literal inside an interpolation (e.g. the
    branches of ``${cond ? '-right-px' : 'right-0'}``) is yielded as its
    own literal, because at runtime it becomes part of the class list.
    """
    out, i, n = [], 0, len(text)
    while i < n:
        two = text[i:i + 2]
        if two == "//":
            j = text.find("\n", i)
            i = n if j < 0 else j
            continue
        if two == "/*":
            j = text.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        c = text[i]
        if c in "\"'`":
            q, j, buf = c, i + 1, []
            while j < n:
                if text[j] == "\\":
                    buf.append(text[j:j + 2])
                    j += 2
                    continue
                if q == "`" and text[j:j + 2] == "${":
                    end = _interp_end(text, j + 2)
                    # String literals inside the interpolation are
                    # class-list fragments at runtime; collect them
                    # separately so a non-class string there cannot
                    # poison the surrounding literal's plausibility.
                    out.extend(extract_literals(text[j + 2:end - 1]))
                    buf.append(" ")
                    j = end
                    continue
                if text[j] == q:
                    break
                if q != "`" and text[j] == "\n":
                    break
                buf.append(text[j])
                j += 1
            out.append("".join(buf))
            i = j + 1
        else:
            i += 1
    return out


def collect_tokens(input_dirs):
    """Scan input dirs; return (Counter of tokens, stats dict)."""
    counts = Counter()
    stats = {"files": 0, "literals": 0, "js_singletons": Counter(),
             "js_fragments": Counter()}
    for d in input_dirs:
        for path in sorted(d.rglob("*.tsx")) + sorted(d.rglob("*.ts")):
            stats["files"] += 1
            text = path.read_text(errors="ignore")
            for lit in extract_literals(text):
                if any(ch in lit for ch in ";{}"):
                    continue  # CSS/GLSL/JS code, never a class list
                parts = lit.split()
                if not parts:
                    continue
                if len(parts) == 1 and parts[0] in JS_SINGLETON_SKIP:
                    stats["js_singletons"][parts[0]] += 1
                    continue
                if not all(token_plausible(t) for t in parts):
                    continue
                stats["literals"] += 1
                for t in parts:
                    if is_js_fragment(t):
                        stats["js_fragments"][t] += 1
                        continue
                    counts[t] += 1
    return counts, stats

# ---------------------------------------------------------------------------
# Value helpers
# ---------------------------------------------------------------------------

def fmt_rem(units):
    v = units * 0.25
    if v == int(v):
        return f"{int(v)}rem"
    return f"{v:.4f}".rstrip("0").rstrip(".") + "rem"


def normalize_calc_spaces(v):
    """Add missing whitespace around binary - / + (and ')' / digit) in
    calc()/min()/max() values, e.g. ``100%-2rem`` -> ``100% - 2rem``.
    Identifier hyphens (``ease-out``, ``var(--x-y)``) are untouched:
    a '-' is only spaced when it sits between a value and a value
    (digit, '.', '(' or a var()/calc()/min()/max()/clamp() call)."""
    out, i = [], 0
    while i < len(v):
        ch = v[i]
        if ch in "+-":
            prev = v[i - 1] if i > 0 else ""
            nxt = v[i + 1] if i + 1 < len(v) else ""
            nxt_fn = v.startswith(("var(", "calc(", "min(", "max(",
                                   "clamp("), i + 1)
            nxt_val = nxt.isdigit() or nxt in ".("
            prev_ok = prev.isdigit() or prev in ")%]." or prev.isalpha()
            if (prev_ok and prev != "-" and (nxt_fn or nxt_val)
                    and not (prev.isalpha() and nxt.isalpha()
                             and not nxt_fn)):
                out.append(f" {ch} ")
                i += 1
                continue
        if ch == "/":
            prev = v[i - 1] if i > 0 else ""
            nxt = v[i + 1] if i + 1 < len(v) else ""
            if prev == ")" and nxt.isdigit():
                out.append(" / ")
                i += 1
                continue
        out.append(ch)
        i += 1
    return "".join(out)


def arb_value(v):
    """An arbitrary [...] value: underscores are Tailwind's spaces."""
    return normalize_calc_spaces(v.replace("_", " "))


def spacing_value(v, neg=False):
    """A spacing-scale value (p/m/gap/inset/top/.../leading)."""
    if v == "px":
        val = "1px"
    elif v == "0":
        val = "0"
    elif v == "auto":
        val = "auto"
    elif v == "full":
        val = "100%"
    elif v.startswith("[") and v.endswith("]"):
        val = arb_value(v[1:-1])
    elif v.startswith("(") and v.endswith(")"):
        val = f"var({v[1:-1]})"
    elif re.fullmatch(r"\d+/\d+", v):
        a, b = v.split("/")
        val = f"{float(a) / float(b) * 100:g}%"
    elif re.fullmatch(r"\d+(\.\d+)?", v):
        val = fmt_rem(float(v))
    else:
        return None
    if neg and val not in ("0", "auto"):
        val = val[1:] if val.startswith("-") else "-" + val
    return val


def size_value(v, neg=False):
    """A sizing value (h/w/size/min-*/max-*): spacing scale plus keywords."""
    if v in ("fit",):
        val = "fit-content"
    elif v == "max":
        val = "max-content"
    elif v == "min":
        val = "min-content"
    elif v == "screen":
        val = "100vw"
    else:
        val = spacing_value(v, neg)
    return val


def resolve_color(name):
    if name in PALETTE:
        return PALETTE[name]
    if re.fullmatch(r"#[0-9a-fA-F]{3,8}", name):
        return name
    return None


def opacity_pct(mod):
    """An opacity modifier (/8, /[0.05], /(--var)) -> color-mix percentage."""
    if mod.startswith("(") and mod.endswith(")"):
        return f"var({mod[1:-1]})"
    if mod.startswith("[") and mod.endswith("]"):
        try:
            return f"{float(mod[1:-1]) * 100:g}%"
        except ValueError:
            return None
    if mod.isdigit():
        return f"{mod}%"
    return None


def with_opacity(color, mod):
    pct = opacity_pct(mod)
    if pct is None:
        return None
    return f"color-mix(in oklab, {color} {pct}, transparent)"


def split_opacity(core):
    """Split a top-level '/opacity' off a colour utility, if present."""
    parts = split_top_level(core, "/")
    if len(parts) == 2:
        base, mod = parts
        if re.match(r"^(bg|text|border|ring|outline|decoration|divide|fill|stroke)-", base):
            if mod.isdigit() or mod.startswith("[") or mod.startswith("("):
                return base, mod
    return core, None


# Filter / backdrop-filter are composed through variables (Tailwind v4
# pattern) so blur + saturate on one element do not clobber each other.
FILTER_VARS = ("--tw-blur", "--tw-brightness", "--tw-contrast",
               "--tw-grayscale", "--tw-hue-rotate", "--tw-invert",
               "--tw-saturate", "--tw-sepia", "--tw-drop-shadow")
BACKDROP_VARS = tuple(v.replace("--tw-", "--tw-backdrop-")
                      for v in FILTER_VARS)


def _composed_filter(vars_, var, value):
    decls = [(var, value)]
    decls.append(("filter" if vars_ is FILTER_VARS else "backdrop-filter",
                  " ".join(f"var({v},)" for v in vars_)))
    return decls


def _composed_backdrop(var, value):
    decls = [(var, value)]
    decls.append(("backdrop-filter",
                  " ".join(f"var({v},)" for v in BACKDROP_VARS)))
    return decls


# ---------------------------------------------------------------------------
# Core utility -> declarations
# ---------------------------------------------------------------------------

BARE_DECLS = {
    "flex": [("display", "flex")],
    "inline-flex": [("display", "inline-flex")],
    "grid": [("display", "grid")],
    "block": [("display", "block")],
    "hidden": [("display", "none")],
    "inline": [("display", "inline")],
    "inline-block": [("display", "inline-block")],
    "inline-grid": [("display", "inline-grid")],
    "contents": [("display", "contents")],
    "relative": [("position", "relative")],
    "absolute": [("position", "absolute")],
    "fixed": [("position", "fixed")],
    "sticky": [("position", "sticky")],
    "static": [("position", "static")],
    "visible": [("visibility", "visible")],
    "invisible": [("visibility", "hidden")],
    "isolate": [("isolation", "isolate")],
    "truncate": [("overflow", "hidden"), ("text-overflow", "ellipsis"),
                 ("white-space", "nowrap")],
    "sr-only": [("position", "absolute"), ("width", "1px"),
                ("height", "1px"), ("padding", "0"), ("margin", "-1px"),
                ("overflow", "hidden"), ("clip", "rect(0, 0, 0, 0)"),
                ("white-space", "nowrap"), ("border-width", "0")],
    "select-none": [("user-select", "none")],
    "select-text": [("user-select", "text")],
    "select-all": [("user-select", "all")],
    "select-auto": [("user-select", "auto")],
    "appearance-none": [("appearance", "none")],
    "caret-transparent": [("caret-color", "transparent")],
    "box-content": [("box-sizing", "content-box")],
    "box-border": [("box-sizing", "border-box")],
    "uppercase": [("text-transform", "uppercase")],
    "lowercase": [("text-transform", "lowercase")],
    "capitalize": [("text-transform", "capitalize")],
    "normal-case": [("text-transform", "none")],
    "italic": [("font-style", "italic")],
    "not-italic": [("font-style", "normal")],
    "underline": [("text-decoration-line", "underline")],
    "line-through": [("text-decoration-line", "line-through")],
    "no-underline": [("text-decoration-line", "none")],
    "antialiased": [("-webkit-font-smoothing", "antialiased"),
                    ("-moz-osx-font-smoothing", "grayscale")],
    "tabular-nums": [("font-variant-numeric", "tabular-nums")],
    "text-pretty": [("text-wrap", "pretty")],
    "text-balance": [("text-wrap", "balance")],
    "text-center": [("text-align", "center")],
    "text-left": [("text-align", "left")],
    "text-right": [("text-align", "right")],
    "text-justify": [("text-align", "justify")],
    "pointer-events-none": [("pointer-events", "none")],
    "pointer-events-auto": [("pointer-events", "auto")],
    "touch-none": [("touch-action", "none")],
    "touch-auto": [("touch-action", "auto")],
    "touch-pan-x": [("touch-action", "pan-x")],
    "touch-pan-y": [("touch-action", "pan-y")],
    "touch-manipulation": [("touch-action", "manipulation")],
    "overflow-hidden": [("overflow", "hidden")],
    "overflow-visible": [("overflow", "visible")],
    "overflow-auto": [("overflow", "auto")],
    "overflow-scroll": [("overflow", "scroll")],
    "overflow-x-auto": [("overflow-x", "auto")],
    "overflow-y-auto": [("overflow-y", "auto")],
    "overflow-x-hidden": [("overflow-x", "hidden")],
    "overflow-y-hidden": [("overflow-y", "hidden")],
    "overscroll-contain": [("overscroll-behavior", "contain")],
    "overscroll-auto": [("overscroll-behavior", "auto")],
    "overscroll-none": [("overscroll-behavior", "none")],
    "whitespace-nowrap": [("white-space", "nowrap")],
    "whitespace-pre": [("white-space", "pre")],
    "whitespace-normal": [("white-space", "normal")],
    "whitespace-pre-wrap": [("white-space", "pre-wrap")],
    "whitespace-pre-line": [("white-space", "pre-line")],
    "whitespace-break-spaces": [("white-space", "break-spaces")],
    "flex-1": [("flex", "1 1 0%")],
    "flex-col": [("flex-direction", "column")],
    "flex-row": [("flex-direction", "row")],
    "flex-col-reverse": [("flex-direction", "column-reverse")],
    "flex-row-reverse": [("flex-direction", "row-reverse")],
    "flex-wrap": [("flex-wrap", "wrap")],
    "flex-wrap-reverse": [("flex-wrap", "wrap-reverse")],
    "flex-nowrap": [("flex-wrap", "nowrap")],
    "shrink-0": [("flex-shrink", "0")],
    "shrink": [("flex-shrink", "1")],
    "grow": [("flex-grow", "1")],
    "grow-0": [("flex-grow", "0")],
    "min-w-0": [("min-width", "0")],
    "place-items-center": [("place-items", "center")],
    "will-change-transform": [("will-change", "transform")],
    "will-change-auto": [("will-change", "auto")],
    "will-change-scroll": [("will-change", "scroll-position")],
    "will-change-contents": [("will-change", "contents")],
    "@container": [("container-type", "inline-size")],
}

TEXT_SIZES = {
    "xs": ("0.75rem", "1rem"), "sm": ("0.875rem", "1.25rem"),
    "base": ("1rem", "1.5rem"), "lg": ("1.125rem", "1.75rem"),
    "xl": ("1.25rem", "1.75rem"), "2xl": ("1.5rem", "2rem"),
}

CURSORS = {"pointer", "default", "grab", "grabbing", "not-allowed",
           "wait", "text", "move", "help", "crosshair", "zoom-in",
           "zoom-out"}

LEADING = {"none": "1", "tight": "1.25", "snug": "1.375",
           "normal": "1.5", "relaxed": "1.625", "loose": "2"}

TRACKING = {"tight": "-0.025em", "normal": "0em", "wide": "0.025em"}

JUSTIFY = {"center": "center", "between": "space-between",
           "start": "flex-start", "end": "flex-end",
           "around": "space-around", "evenly": "space-evenly"}
ALIGN = {"center": "center", "start": "flex-start", "end": "flex-end",
         "baseline": "baseline", "stretch": "stretch"}


def translate_core(core):
    """Translate one bare utility (no variants, no '!') -> declarations
    list [(prop, value), ...], or None if untranslatable."""
    neg = False
    if core.startswith("-"):
        neg, core = True, core[1:]

    # Arbitrary property [prop:value] (underscores -> spaces).
    if core.startswith("[") and core.endswith("]"):
        inner = core[1:-1]
        if ":" not in inner:
            return None
        prop, val = inner.split(":", 1)
        return [(prop, arb_value(val))]

    base, mod = split_opacity(core)

    if base in BARE_DECLS:
        decls = list(BARE_DECLS[base])
        if neg:  # e.g. -invisible / -grow: not meaningful, leave as-is
            return None
        return decls

    # v4 var shorthand: h-(--x), basis-(--x), opacity-(--x), origin-(--x).
    # Unknown prefixes fall through to the branches below instead of
    # failing here (e.g. backdrop-blur-(--x) is a backdrop utility).
    m = re.fullmatch(r"([a-z][\w-]*)-\((--[-\w]+)\)", base)
    if m:
        prefix, var = m.group(1), m.group(2)
        prop = {"h": "height", "w": "width",
                "basis": "flex-basis", "opacity": "opacity",
                "origin": "transform-origin"}.get(prefix)
        if prefix == "size":
            return [("width", f"var({var})"), ("height", f"var({var})")]
        if prop is not None:
            return [(prop, f"var({var})")]

    # ---- spacing families -----------------------------------------------
    for prefix, props in (
            ("p-", ["padding"]), ("px-", ["padding-inline"]),
            ("py-", ["padding-block"]), ("pt-", ["padding-top"]),
            ("pr-", ["padding-right"]), ("pb-", ["padding-bottom"]),
            ("pl-", ["padding-left"]),
            ("ps-", ["padding-inline-start"]),
            ("pe-", ["padding-inline-end"]),
            ("m-", ["margin"]), ("mx-", ["margin-inline"]),
            ("my-", ["margin-block"]), ("mt-", ["margin-top"]),
            ("mr-", ["margin-right"]), ("mb-", ["margin-bottom"]),
            ("ml-", ["margin-left"]),
            ("ms-", ["margin-inline-start"]),
            ("me-", ["margin-inline-end"]),
            ("gap-", ["gap"]),
            ("inset-x-", ["left", "right"]),
            ("inset-y-", ["top", "bottom"]),
            ("inset-", ["inset"]),
            ("top-", ["top"]), ("right-", ["right"]),
            ("bottom-", ["bottom"]), ("left-", ["left"]),
            ("start-", ["inset-inline-start"]),
            ("end-", ["inset-inline-end"]),
    ):
        if base.startswith(prefix):
            val = spacing_value(base[len(prefix):], neg)
            if val is None:
                return None
            return [(p, val) for p in props]

    # ---- sizing -----------------------------------------------------------
    MAX_W_NAMED = {"xs": "20rem", "sm": "24rem", "md": "28rem",
                   "lg": "32rem", "xl": "36rem", "2xl": "42rem",
                   "3xl": "48rem", "4xl": "56rem", "5xl": "64rem",
                   "6xl": "72rem", "7xl": "80rem", "full": "100%",
                   "none": "none", "prose": "65ch", "screen": "100vw"}
    if base.startswith("max-w-"):
        rest = base[len("max-w-"):]
        if rest in MAX_W_NAMED:
            return [("max-width", MAX_W_NAMED[rest])]
    for prefix, props in (
            ("size-", ["width", "height"]),
            ("min-w-", ["min-width"]), ("max-w-", ["max-width"]),
            ("min-h-", ["min-height"]), ("max-h-", ["max-height"]),
            ("h-", ["height"]), ("w-", ["width"]),
    ):
        if base.startswith(prefix):
            val = size_value(base[len(prefix):], neg)
            if val is None:
                return None
            return [(p, val) for p in props]

    if base.startswith("basis-"):
        val = size_value(base[len("basis-"):], neg)
        return [("flex-basis", val)] if val is not None else None

    if base.startswith("order-"):
        try:
            n = int(base[len("order-"):])
        except ValueError:
            return None
        return [("order", str(-n if neg else n))]

    if base.startswith("z-"):
        rest = base[2:]
        if rest.startswith("[") and rest.endswith("]"):
            return [("z-index", arb_value(rest[1:-1]))]
        try:
            n = int(rest)
        except ValueError:
            return None
        return [("z-index", str(-n if neg else n))]

    if base.startswith("col-start-"):
        return [("grid-column-start", base[len("col-start-"):])]
    if base.startswith("row-start-"):
        return [("grid-row-start", base[len("row-start-"):])]
    if base.startswith("grid-cols-"):
        rest = base[len("grid-cols-"):]
        if rest.startswith("[") and rest.endswith("]"):
            return [("grid-template-columns", arb_value(rest[1:-1]))]
        return None

    # ---- transforms -------------------------------------------------------
    if base.startswith("translate-x-"):
        val = spacing_value(base[len("translate-x-"):], neg)
        return [("translate", f"{val} 0")] if val is not None else None
    if base.startswith("translate-y-"):
        val = spacing_value(base[len("translate-y-"):], neg)
        return [("translate", f"0 {val}")] if val is not None else None
    if base.startswith("scale-x-") or base.startswith("scale-y-"):
        axis = base[6]
        rest = base[8:]
        if rest.startswith("[") and rest.endswith("]"):
            v = arb_value(rest[1:-1])
        elif re.fullmatch(r"\d+(\.\d+)?", rest):
            v = f"{float(rest) / 100:g}"
        else:
            return None
        if neg:
            v = v[1:] if v.startswith("-") else "-" + v
        return [("scale", f"{v} 1" if axis == "x" else f"1 {v}")]
    if base.startswith("scale-"):
        rest = base[len("scale-"):]
        if rest.startswith("[") and rest.endswith("]"):
            v = arb_value(rest[1:-1])
        elif re.fullmatch(r"\d+(\.\d+)?", rest):
            v = f"{float(rest) / 100:g}"
        else:
            return None
        if neg:
            v = v[1:] if v.startswith("-") else "-" + v
        return [("scale", v)]
    if base.startswith("rotate-"):
        rest = base[len("rotate-"):]
        if rest.startswith("[") and rest.endswith("]"):
            return [("rotate", arb_value(rest[1:-1]))]
        if re.fullmatch(r"\d+(\.\d+)?", rest):
            return [("rotate", f"{rest}deg")]
        return None
    if base.startswith("origin-"):
        rest = base[len("origin-"):]
        if rest.startswith("(") and rest.endswith(")"):
            return [("transform-origin", f"var({rest[1:-1]})")]
        if rest in ("left", "right", "top", "bottom", "center"):
            return [("transform-origin", rest)]
        if rest.startswith("[") and rest.endswith("]"):
            return [("transform-origin", arb_value(rest[1:-1]))]
        return None

    # ---- text -------------------------------------------------------------
    if base.startswith("text-"):
        rest = base[len("text-"):]
        if rest in TEXT_SIZES:
            size, lh = TEXT_SIZES[rest]
            return [("font-size", size), ("line-height", lh)]
        if rest.startswith("[") and rest.endswith("]"):
            inner = rest[1:-1]
            if inner.startswith("color:"):
                return [("color", arb_value(inner[len("color:"):]))]
            return [("font-size", arb_value(inner))]
        color = resolve_color(rest)
        if color is not None:
            if mod is not None:
                mixed = with_opacity(color, mod)
                return [("color", mixed)] if mixed else None
            return [("color", color)]
        return None

    # ---- background -------------------------------------------------------
    if base.startswith("bg-"):
        rest = base[len("bg-"):]
        if rest.startswith("[") and rest.endswith("]"):
            return [("background-color", arb_value(rest[1:-1]))]
        color = resolve_color(rest)
        if color is not None:
            if mod is not None:
                mixed = with_opacity(color, mod)
                return ([("background-color", mixed)]
                        if mixed else None)
            return [("background-color", color)]
        return None

    # ---- border -----------------------------------------------------------
    if base == "border":
        return [("border-style", "solid"), ("border-width", "1px")]
    if base == "border-0":
        return [("border-width", "0px")]
    if base.startswith("border-"):
        rest = base[len("border-"):]
        if rest.startswith("[") and rest.endswith("]"):
            return [("border-color", arb_value(rest[1:-1]))]
        color = resolve_color(rest)
        if color is not None:
            if mod is not None:
                mixed = with_opacity(color, mod)
                return [("border-color", mixed)] if mixed else None
            return [("border-color", color)]
        return None

    # ---- rounded ----------------------------------------------------------
    if base.startswith("rounded"):
        rest = base[len("rounded"):]
        named = {"": "0.25rem", "-none": "0", "-sm": "0.125rem",
                 "-md": "0.375rem", "-lg": "0.5rem", "-xl": "0.75rem",
                 "-2xl": "1rem", "-3xl": "1.5rem", "-full": "9999px"}
        if rest in named:
            return [("border-radius", named[rest])]
        m = re.fullmatch(r"-(t|r|b|l)-(\[.+|full|none\])", rest)
        if m:
            side, v = m.group(1), m.group(2)
            val = ("9999px" if v == "full" else "0" if v == "none"
                   else arb_value(v[1:-1]))
            sides = {"t": ("border-top-left-radius",
                           "border-top-right-radius"),
                     "r": ("border-top-right-radius",
                           "border-bottom-right-radius"),
                     "b": ("border-bottom-left-radius",
                           "border-bottom-right-radius"),
                     "l": ("border-top-left-radius",
                           "border-bottom-left-radius")}[side]
            return [(p, val) for p in sides]
        m = re.fullmatch(r"-\[(.+)\]", rest)
        if m:
            return [("border-radius", arb_value(m.group(1)))]
        return None

    # ---- shadow -----------------------------------------------------------
    if base == "shadow-sm":
        return [("box-shadow",
                 "0 1px 3px 0 rgb(0 0 0 / 0.1), "
                 "0 1px 2px -1px rgb(0 0 0 / 0.1)")]
    if base == "shadow":
        return [("box-shadow",
                 "0 1px 3px 0 rgb(0 0 0 / 0.1), "
                 "0 1px 2px -1px rgb(0 0 0 / 0.1)")]
    if base.startswith("shadow-"):
        rest = base[len("shadow-"):]
        if rest.startswith("[") and rest.endswith("]"):
            return [("box-shadow", arb_value(rest[1:-1]))]
        return None

    # ---- opacity ----------------------------------------------------------
    if base.startswith("opacity-"):
        rest = base[len("opacity-"):]
        if rest.startswith("[") and rest.endswith("]"):
            return [("opacity", arb_value(rest[1:-1]))]
        if rest.startswith("(") and rest.endswith(")"):
            return [("opacity", f"var({rest[1:-1]})")]
        if re.fullmatch(r"\d+(\.\d+)?", rest):
            return [("opacity", f"{float(rest) / 100:g}")]
        return None

    # ---- ring (approximated with box-shadow; --tw-ring-color links the
    # width rule to the colour rule) ---------------------------------------
    if base == "ring-1":
        return [("box-shadow",
                 "0 0 0 1px var(--tw-ring-color, currentColor)")]
    if base == "ring-2":
        return [("box-shadow",
                 "0 0 0 2px var(--tw-ring-color, currentColor)")]
    if base == "ring-inset":
        # Used together with ring-2 in this codebase.
        return [("box-shadow",
                 "inset 0 0 0 2px var(--tw-ring-color, currentColor)")]
    if base == "ring-offset-2":
        # Used together with ring-2 in this codebase: offset ring plus
        # the 2px ring itself, so this rule (sorted after ring-2) wins.
        return [("box-shadow",
                 "0 0 0 2px #fff, "
                 "0 0 0 4px var(--tw-ring-color, currentColor)")]
    if base.startswith("ring-"):
        rest = base[len("ring-"):]
        if rest.startswith("[") and rest.endswith("]"):
            inner = rest[1:-1]
            color = resolve_color(inner) or arb_value(inner)
            return [("--tw-ring-color", color)]
        color = resolve_color(rest)
        if color is not None:
            if mod is not None:
                mixed = with_opacity(color, mod)
                return ([("--tw-ring-color", mixed)]
                        if mixed else None)
            return [("--tw-ring-color", color)]
        return None

    # ---- outline ----------------------------------------------------------
    if base == "outline-none":
        return [("outline-style", "none")]
    if base == "outline-0":
        return [("outline-width", "0px"), ("outline-style", "solid")]
    if base.startswith("outline-offset-"):
        rest = base[len("outline-offset-"):]
        if rest.isdigit():
            v = f"{rest}px"
            return [("outline-offset", "-" + v if neg else v)]
        return None
    if base.startswith("outline-"):
        rest = base[len("outline-"):]
        if rest.isdigit():
            return [("outline-width", f"{rest}px"),
                    ("outline-style", "solid")]
        if rest.startswith("[") and rest.endswith("]"):
            inner = rest[1:-1]
            color = resolve_color(inner) or arb_value(inner)
            return [("outline-color", color)]
        color = resolve_color(rest)
        if color is not None:
            return [("outline-color", color)]
        return None

    # ---- font / leading / tracking / cursor -------------------------------
    if base.startswith("font-"):
        rest = base[len("font-"):]
        weights = {"thin": "100", "extralight": "200", "light": "300",
                   "normal": "400", "medium": "500", "semibold": "600",
                   "bold": "700", "extrabold": "800", "black": "900"}
        if rest in weights:
            return [("font-weight", weights[rest])]
        return None
    if base.startswith("leading-"):
        rest = base[len("leading-"):]
        if rest in LEADING:
            return [("line-height", LEADING[rest])]
        if rest.startswith("[") and rest.endswith("]"):
            return [("line-height", arb_value(rest[1:-1]))]
        val = spacing_value(rest, neg)
        return [("line-height", val)] if val is not None else None
    if base.startswith("tracking-"):
        rest = base[len("tracking-"):]
        if rest in TRACKING:
            return [("letter-spacing", TRACKING[rest])]
        if rest.startswith("[") and rest.endswith("]"):
            return [("letter-spacing", arb_value(rest[1:-1]))]
        return None
    if base.startswith("cursor-"):
        rest = base[len("cursor-"):]
        if rest in CURSORS:
            return [("cursor", rest)]
        if rest.startswith("[") and rest.endswith("]"):
            return [("cursor", arb_value(rest[1:-1]))]
        return None

    # ---- transition / duration / delay / ease ------------------------------
    if base.startswith("transition-"):
        rest = base[len("transition-"):]
        props = {
            "none": "none", "all": "all",
            "colors": ("color, background-color, border-color, "
                       "text-decoration-color, fill, stroke"),
            "opacity": "opacity", "shadow": "box-shadow",
            "transform": "transform, translate, scale, rotate",
        }
        if rest in props:
            # Only transition-property: every use in this codebase pairs
            # the utility with an explicit duration-*/ease-*.
            return [("transition-property", props[rest])]
        if rest.startswith("[") and rest.endswith("]"):
            return [("transition-property", arb_value(rest[1:-1]))]
        return None
    if base.startswith("duration-"):
        rest = base[len("duration-"):]
        if rest.isdigit():
            return [("transition-duration", f"{rest}ms")]
        if rest.startswith("[") and rest.endswith("]"):
            return [("transition-duration", arb_value(rest[1:-1]))]
        return None
    if base.startswith("delay-"):
        rest = base[len("delay-"):]
        if rest.isdigit():
            return [("transition-delay",
                     "0s" if rest == "0" else f"{rest}ms")]
        if rest.startswith("[") and rest.endswith("]"):
            return [("transition-delay", arb_value(rest[1:-1]))]
        return None
    if base.startswith("ease-"):
        rest = base[len("ease-"):]
        eases = {"linear": "linear",
                 "in": "cubic-bezier(0.4, 0, 1, 1)",
                 "out": "cubic-bezier(0, 0, 0.2, 1)",
                 "in-out": "cubic-bezier(0.4, 0, 0.2, 1)"}
        if rest in eases:
            return [("transition-timing-function", eases[rest])]
        if rest.startswith("[") and rest.endswith("]"):
            return [("transition-timing-function",
                     arb_value(rest[1:-1]))]
        return None

    # ---- filter / backdrop-filter (composed via variables) -----------------
    if base == "blur":
        return _composed_filter(FILTER_VARS, "--tw-blur", "blur(8px)")
    if base == "blur-none":
        return _composed_filter(FILTER_VARS, "--tw-blur", "")
    if base.startswith("blur-"):
        rest = base[len("blur-"):]
        if rest.startswith("[") and rest.endswith("]"):
            return _composed_filter(FILTER_VARS, "--tw-blur",
                                    f"blur({arb_value(rest[1:-1])})")
        return None
    if base.startswith("brightness-"):
        rest = base[len("brightness-"):]
        if rest.startswith("[") and rest.endswith("]"):
            return _composed_filter(FILTER_VARS, "--tw-brightness",
                                    f"brightness({arb_value(rest[1:-1])})")
        if re.fullmatch(r"\d+(\.\d+)?", rest):
            return _composed_filter(FILTER_VARS, "--tw-brightness",
                                    f"brightness({float(rest) / 100:g})")
        return None
    if base.startswith("backdrop-"):
        rest = base[len("backdrop-"):]
        fn_map = {"blur": ("--tw-backdrop-blur", "blur"),
                  "brightness": ("--tw-backdrop-brightness", "brightness"),
                  "contrast": ("--tw-backdrop-contrast", "contrast"),
                  "grayscale": ("--tw-backdrop-grayscale", "grayscale"),
                  "hue-rotate": ("--tw-backdrop-hue-rotate", "hue-rotate"),
                  "invert": ("--tw-backdrop-invert", "invert"),
                  "saturate": ("--tw-backdrop-saturate", "saturate"),
                  "sepia": ("--tw-backdrop-sepia", "sepia")}
        for fn, (var, css_fn) in fn_map.items():
            if rest == fn or rest.startswith(fn + "-"):
                arg = rest[len(fn):].lstrip("-")
                if fn == "blur":
                    named = {"sm": "4px", "md": "12px", "lg": "16px",
                             "xl": "24px", "2xl": "40px", "3xl": "64px",
                             "none": ""}
                    if arg in named:
                        return _composed_backdrop(
                            var, f"blur({named[arg]})" if named[arg] else "")
                if arg.startswith("[") and arg.endswith("]"):
                    return _composed_backdrop(
                        var, f"{css_fn}({arb_value(arg[1:-1])})")
                if arg.startswith("(") and arg.endswith(")"):
                    return _composed_backdrop(
                        var, f"{css_fn}(var({arg[1:-1]}))")
                if re.fullmatch(r"\d+(\.\d+)?", arg):
                    return _composed_backdrop(
                        var, f"{css_fn}({float(arg) / 100:g})")
                return None
        return None

    # ---- flex / grid alignment ---------------------------------------------
    if base.startswith("flex-"):
        rest = base[len("flex-"):]
        if rest == "1":
            return [("flex", "1 1 0%")]
        if rest == "auto":
            return [("flex", "1 1 auto")]
        if rest == "initial":
            return [("flex", "0 1 auto")]
        if rest == "none":
            return [("flex", "none")]
        return None
    if base.startswith("justify-"):
        rest = base[len("justify-"):]
        if rest in JUSTIFY:
            return [("justify-content", JUSTIFY[rest])]
        if rest.startswith("items-"):
            v = rest[len("items-"):]
            if v in ("center", "start", "end", "stretch", "baseline"):
                return [("justify-items",
                         {"start": "start", "end": "end"}.get(v, v))]
        if rest.startswith("self-"):
            v = rest[len("self-"):]
            if v in ("start", "end", "center", "stretch", "auto"):
                return [("justify-self", v)]
        return None
    if base.startswith("items-"):
        rest = base[len("items-"):]
        if rest in ALIGN:
            return [("align-items", ALIGN[rest])]
        return None
    if base.startswith("content-"):
        rest = base[len("content-"):]
        if rest in ALIGN or rest in JUSTIFY:
            return [("align-content", ALIGN.get(rest, JUSTIFY[rest]))]
        return None
    if base.startswith("self-"):
        rest = base[len("self-"):]
        if rest in ("auto", "start", "end", "center", "stretch",
                    "baseline"):
            return [("align-self", rest)]
        return None
    if base.startswith("place-"):
        rest = base[len("place-"):]
        if rest.startswith("items-"):
            v = rest[len("items-"):]
            if v in ("center", "start", "end", "stretch", "baseline"):
                return [("place-items", v)]
        return None
    if base.startswith("shrink-"):
        rest = base[len("shrink-"):]
        if rest.isdigit():
            return [("flex-shrink", rest)]
        if rest.startswith("[") and rest.endswith("]"):
            return [("flex-shrink", arb_value(rest[1:-1]))]
        return None

    return None

# ---------------------------------------------------------------------------
# CSS escaping
# ---------------------------------------------------------------------------

def escape_class(name):
    out = []
    for i, ch in enumerate(name):
        if ch.isascii() and (ch.isalnum() or ch in ("-", "_")):
            if ch == "-" and i == 0:
                out.append("\\-")
            else:
                out.append(ch)
        else:
            out.append("\\" + ch)
    return "".join(out)


def normalize_attrs(fragment):
    """Quote bare values in attribute selectors: [a=b] -> [a="b"]."""
    return re.sub(r"\[([\w-]+)=([^\]\"'\s]+)\]",
                  r'[\1="\2"]', fragment)


def parse_data_attr(inner):
    """'open' -> [data-open]; 'glass-tone=dark' -> [data-glass-tone="dark"]."""
    if "=" in inner:
        name, val = inner.split("=", 1)
        return f'[data-{name}="{val}"]'
    return f"[data-{inner}]"


# ---------------------------------------------------------------------------
# Variants -> selector / media wrappers
# ---------------------------------------------------------------------------

BREAKPOINTS = {"sm": "640px", "md": "768px", "lg": "1024px",
               "xl": "1280px", "2xl": "1536px"}

PSEUDO_VARIANTS = {
    "hover": ":hover", "focus": ":focus", "focus-visible": ":focus-visible",
    "focus-within": ":focus-within", "active": ":active",
    "disabled": ":disabled", "visited": ":visited", "checked": ":checked",
    "first": ":first-child", "last": ":last-child",
    "only": ":only-child", "empty": ":empty",
    "odd": ":nth-child(odd)", "even": ":nth-child(even)",
    "required": ":required", "invalid": ":invalid",
    "read-only": ":read-only", "placeholder-shown": ":placeholder-shown",
    "default": ":default", "autofill": ":autofill", "inert": ":inert",
}

PSEUDO_ELEMENTS = {"placeholder": "::placeholder",
                   "selection": "::selection", "after": "::after",
                   "before": "::before", "marker": "::marker",
                   "first-letter": "::first-letter",
                   "first-line": "::first-line", "backdrop": "::backdrop"}


def _group_sel(name):
    return ".group\\/" + escape_class(name)


def apply_variant(variant, sel, media):
    """Apply one variant segment; returns (sel, media) or None if unknown."""
    if variant in PSEUDO_VARIANTS:
        return sel + PSEUDO_VARIANTS[variant], media
    if variant in PSEUDO_ELEMENTS:
        return sel + PSEUDO_ELEMENTS[variant], media
    if variant == "motion-safe":
        return sel, media + ["@media (prefers-reduced-motion: no-preference)"]
    if variant == "motion-reduce":
        return sel, media + ["@media (prefers-reduced-motion: reduce)"]
    if variant in BREAKPOINTS:
        return sel, media + [f"@media (min-width: {BREAKPOINTS[variant]})"]
    if variant == "rtl":
        return sel + ":where(:dir(rtl) *)", media
    if variant == "ltr":
        return sel + ":where(:dir(ltr) *)", media
    if variant == "*":
        return sel + " > *", media

    m = re.fullmatch(r"@max-\[(.+)\]", variant)
    if m:
        return sel, media + [f"@container (max-width: {arb_value(m.group(1))})"]
    m = re.fullmatch(r"@min-\[(.+)\]", variant)
    if m:
        return sel, media + [f"@container (min-width: {arb_value(m.group(1))})"]
    if variant.startswith("@container"):
        inner = variant[len("@container"):].replace("_", " ")
        inner = re.sub(r":(?=\S)", ": ", inner)
        inner = re.sub(r"\s+", " ", inner).strip()
        return sel, media + [f"@container {inner}"]
    m = re.fullmatch(r"\[@container(.*)\]", variant)
    if m:
        inner = m.group(1).replace("_", " ")
        inner = re.sub(r":(?=\S)", ": ", inner)
        inner = re.sub(r"\s+", " ", inner).strip()
        return sel, media + [f"@container {inner}"]

    m = re.fullmatch(r"aria-([\w-]+)", variant)
    if m:
        return sel + f'[aria-{m.group(1)}="true"]', media
    m = re.fullmatch(r"data-([\w-]+)", variant)
    if m:
        return sel + f"[data-{m.group(1)}]", media
    m = re.fullmatch(r"not-data-([\w-]+)", variant)
    if m:
        return sel + f":not([data-{m.group(1)}])", media
    m = re.fullmatch(r"data-\[(.+)\]", variant)
    if m:
        return sel + parse_data_attr(m.group(1)), media
    m = re.fullmatch(r"not-\[(.+)\]", variant)
    if m:
        return sel + f":not({normalize_attrs(m.group(1))})", media
    m = re.fullmatch(r"has-\[(.+)\]", variant)
    if m:
        return sel + f":has({normalize_attrs(m.group(1))})", media

    m = re.fullmatch(r"in-data-(.+)", variant)
    if m:
        rest = m.group(1)
        if rest.startswith("[") and rest.endswith("]"):
            attr = parse_data_attr(rest[1:-1])
        else:
            attr = f"[data-{rest}]"
        return sel + f":where({attr} *)", media
    m = re.fullmatch(r"in-aria-([\w-]+)", variant)
    if m:
        return (sel + f':where([aria-{m.group(1)}="true"] *)', media)

    # group-* variants: the group element is a named ancestor.
    m = re.fullmatch(r"group-(hover|focus-visible|focus|active|disabled|visited|checked)/(.+)",
                     variant)
    if m:
        pseudo = PSEUDO_VARIANTS[m.group(1)]
        return (sel + ":is(:where(" + _group_sel(m.group(2)) + ")"
                + pseudo + " *)", media)
    m = re.fullmatch(r"group-aria-([\w-]+)/(.+)", variant)
    if m:
        return (sel + ":is(:where(" + _group_sel(m.group(2)) + ")"
                + f'[aria-{m.group(1)}="true"] *)', media)
    m = re.fullmatch(r"group-data-\[(.+)\]/(.+)", variant)
    if m:
        return (sel + ":is(:where(" + _group_sel(m.group(2)) + ")"
                + parse_data_attr(m.group(1)) + " *)", media)
    m = re.fullmatch(r"group-has-\[(.+)\]/(.+)", variant)
    if m:
        return (sel + ":is(:where(" + _group_sel(m.group(2)) + ")"
                + f":has({normalize_attrs(m.group(1))}) *)", media)
    m = re.fullmatch(r"group-\[(.+)\]/(.+)", variant)
    if m:
        return (sel + ":is(:where(" + _group_sel(m.group(2)) + ")"
                + normalize_attrs(m.group(1)) + " *)", media)

    # Arbitrary variants containing &: the template is the selector with
    # & standing for the element itself ('_' is Tailwind's space).
    # This includes [:where(&)]: the upstream Tailwind output for e.g.
    # [:where(&)]:text-white is :where(.<escaped full token>), i.e. the
    # variant wraps the element's own selector. Do NOT short-circuit it
    # to the bare selector: the :where() wrapper is what Tailwind emits,
    # and it is also what keeps this rule at zero specificity (matching
    # upstream), so it cannot outrank a same-property rule that the
    # element's other classes (e.g. a demo tint) set.
    if variant.startswith("[") and "&" in variant:
        template = variant[1:-1].replace("_", " ")
        return template.replace("&", sel), media
    if re.fullmatch(r"\[@media\((.+)\)\]", variant):
        inner = re.sub(r":(?=\S)", ": ",
                       variant[len("[@media("):-len(")]")])
        return sel, media + [f"@media ({inner})"]

    return None


# ---------------------------------------------------------------------------
# Per-token classification
# ---------------------------------------------------------------------------

class Translation:
    def __init__(self, token, selector, decls, media, variant_count):
        self.token = token
        self.selector = selector
        self.decls = decls
        self.media = tuple(media)
        self.variant_count = variant_count


def classify_token(token):
    """Returns (kind, payload) where kind is one of:
    'rule' (Translation), 'dark', 'marker', 'silent', 'unknown' (reason)."""
    important = token.endswith("!")
    core_token = token[:-1] if important else token
    parts = split_top_level(core_token, ":")
    variants, core = parts[:-1], parts[-1]

    if "dark" in variants:
        return "dark", None
    if not variants and core == "grow":
        # Intentionally not emitted: bare .grow collides with the site's
        # own .grow component row style (src/styles.css: flex row card),
        # same name, different meaning. No liquid-glass element carries a
        # bare `grow` class (only the `*:grow` variant form, used by
        # GlassDialogFooter, which is still emitted); emitting it would
        # add flex-grow: 1 to every site .grow row on the demo page.
        return "marker", None
    if MARKER_RE.match(core_token) or MARKER_RE.match(core):
        return "marker", None
    if is_js_fragment(token):
        return "silent", None

    decls = translate_core(core)
    if decls is None:
        return "unknown", f"untranslatable core: {core}"
    if important:
        decls = [(p, v + " !important") for p, v in decls]

    sel = "." + escape_class(token)  # full token incl. trailing '!'
    media = []
    for v in variants:
        applied = apply_variant(v, sel, media)
        if applied is None:
            return "unknown", f"untranslatable variant: {v}"
        sel, media = applied
    if any(v in ("after", "before") for v in variants):
        # ::after/::before only render with content.
        if not any(p == "content" for p, _ in decls):
            decls = decls + [("content", '""')]
    return "rule", Translation(token, sel, decls, media, len(variants))


# ---------------------------------------------------------------------------
# Collision check against the site's own CSS
# ---------------------------------------------------------------------------

def collision_check(tokens, output_path):
    """For every token, check whether the site already defines a class
    with that exact (escaped) name. Returns a list of
    (token, path, snippet, same_meaning, our_decls)."""
    css_files = [p for p in (ROOT / "src").rglob("*.css")
                 if "liquid-glass" not in p.parts
                 and p.resolve() != output_path.resolve()]
    texts = [(p, p.read_text(errors="ignore")) for p in css_files]
    hits = []
    for token in sorted(tokens):
        esc = escape_class(token)
        pat = re.compile(r"\." + re.escape(esc) + r"(?![A-Za-z0-9_-])")
        for path, text in texts:
            m = pat.search(text)
            if not m:
                continue
            brace = text.find("{", m.start())
            end = text.find("}", brace) if brace >= 0 else -1
            snippet = (text[max(0, m.start() - 60):end + 1]
                       if end >= 0 else text[m.start():m.start() + 120])
            snippet = " ".join(snippet.split())
            hits.append((token, path, snippet))
    return hits


def _decls_text(decls):
    return "; ".join(f"{p}: {v}" for p, v in decls)


# ---------------------------------------------------------------------------
# Output
# ---------------------------------------------------------------------------

CSS_HEADER = """/* AUTO-GENERATED — DO NOT EDIT BY HAND.
 * Generated by: scripts/generate-liquid-glass-utils.py
 *   python3 scripts/generate-liquid-glass-utils.py src/components/liquid-glass \\
 *       -o src/components/liquid-glass/liquid-glass-utils.css
 * Source: bilalgursen/liquid-glass (MIT) — upstream source copied verbatim
 *   into src/components/liquid-glass/; this file only translates its
 *   Tailwind v4 utility classes into plain CSS. The site has no Tailwind,
 *   and no global preflight is included (no element-selector resets),
 *   EXCEPT the hand-maintained glass-host shim appended after the generated
 *   rules (PREFLIGHT_SHIM below): upstream components assume Tailwind
 *   preflight, and the site's own src/styles-ios26-liquid-glass.css sets
 *   color/background/border with !important on EVERY input/textarea/select
 *   (plus input::placeholder), which breaks the glass components' own
 *   utilities (text-transparent, placeholder:text-transparent,
 *   bg-transparent) and lets native button faces show through. The shim is
 *   scoped to glass hosts / reel columns only, so the rest of the site is
 *   untouched.
 * dark: variants were DISCARDED: the site is light-theme-only (the
 *   user-facing white theme is final); dark: rules would never apply
 *   under a light OS theme.
 * Regenerate after any change to the upstream files: re-run the generator.
 * NOTE: bare .grow is intentionally NOT emitted — it collides with the
 *   site's own .grow component row style (src/styles.css), same name,
 *   different meaning, and no liquid-glass element carries a bare `grow`
 *   class (only the `*:grow` variant form, which IS emitted below).
 */
"""


# Hand-maintained preflight shim, appended after the generated rules (see the
# header comment). It is NOT derived from the upstream sources, so it is kept
# as a fixed block and survives regeneration. Keep it scoped to glass hosts /
# reel columns; never broaden it to a global element reset.
PREFLIGHT_SHIM = """/* HAND-MAINTAINED PREFLIGHT SHIM (not generated).
 * Upstream components assume Tailwind preflight: buttons render with no
 * background/border of their own, and inputs carry no site-global styling.
 * This site has no preflight, and src/styles-ios26-liquid-glass.css sets
 * color/background/border/border-radius/box-shadow with !important on EVERY
 * input/textarea/select (plus input::placeholder { color: #8290a5
 * !important }). That broke three glass components at once:
 * - GlassDateReel: the segment spinbutton's text-transparent never applied,
 *   so the input's own dark text rendered over the reel (and its white
 *   translucent background + border covered the drum/lens) — the digits
 *   looked cut at the right edge.
 * - GlassSearch: placeholder:text-transparent never applied, so the native
 *   placeholder (#8290a5) printed under the component's own grey
 *   placeholder — a doubled, offset ghost.
 * - GlassCarousel: the dot buttons showed the browser's native button face
 *   (grey #efefef + 2px black border) as tall vertical ovals.
 * The button reset uses :where() so it stays at element specificity and any
 * component class (bg-*, border-*) still wins over it. The input reset needs
 * !important because the site-global rule uses it; background/border are
 * reset for every glass input (all of them are designed transparent and
 * borderless), while colour is only re-asserted for the two utilities that
 * must be transparent (text-transparent, placeholder:text-transparent) —
 * other glass inputs keep the site's dark text colour. The two
 * backdrop-filter lines must stay in this order (-webkit- first,
 * standard last): the CSS minifier drops the standard declaration when
 * it comes before its -webkit- twin, and the site-global rule then
 * leaves blur(8px) on the input. That matters most for the reel — its
 * segment input sits above the lens text (z-3) and is transparent, so
 * its backdrop blur would blur the digits themselves.
 */
:where([data-glass-host]) button,
:where([data-glass-carousel-dot]) {
  background: transparent;
  border: 0;
}
[data-glass-host] input,
[data-glass-host] textarea,
[data-glass-host] select,
[data-reel] input {
  background: transparent !important;
  border: 0 !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  -webkit-backdrop-filter: none !important;
  backdrop-filter: none !important;
}
[data-glass-host] input.text-transparent,
[data-reel] input.text-transparent {
  color: transparent !important;
}
[data-glass-host] .placeholder\\:text-transparent::placeholder,
[data-reel] .placeholder\\:text-transparent::placeholder {
  color: transparent !important;
}
"""


def render_css(rules):
    """rules: list[Translation], deterministically sorted."""
    ordered = sorted(rules, key=lambda r: (len(r.media), r.media,
                                           r.variant_count, r.selector))
    chunks = [CSS_HEADER.rstrip("\n")]
    for rule in ordered:
        body_lines = [f"  {p}: {v};" for p, v in rule.decls]
        block = f"{rule.selector} {{\n" + "\n".join(body_lines) + "\n}"
        for wrapper in reversed(rule.media):
            indented = "\n".join("  " + line if line else line
                                 for line in block.split("\n"))
            block = f"{wrapper} {{\n{indented}\n}}"
        chunks.append(block)
    chunks.append(PREFLIGHT_SHIM.rstrip("\n"))
    return "\n\n".join(chunks) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser(
        description="Translate Tailwind utilities used by "
                    "src/components/liquid-glass into plain CSS.")
    ap.add_argument("inputs", nargs="*", default=[str(DEFAULT_INPUT)],
                    help="directories to scan (default: %(default)s)")
    ap.add_argument("-o", "--output", default=str(DEFAULT_OUTPUT),
                    help="output CSS file (default: %(default)s)")
    args = ap.parse_args(argv)

    input_dirs = []
    for raw in args.inputs:
        p = pathlib.Path(raw)
        if not p.is_absolute():
            p = (pathlib.Path.cwd() / p) if (pathlib.Path.cwd() / p).exists() \
                else (ROOT / p)
        input_dirs.append(p)
    output_path = pathlib.Path(args.output)
    if not output_path.is_absolute():
        output_path = (pathlib.Path.cwd() / output_path) \
            if (pathlib.Path.cwd() / output_path).parent.exists() \
            else (ROOT / output_path)

    counts, stats = collect_tokens(input_dirs)
    total = sum(counts.values())

    rules, dark, markers, silent, unknown = [], Counter(), Counter(), \
        Counter(), Counter()
    unknown_reasons = {}
    for token, n in counts.items():
        kind, payload = classify_token(token)
        if kind == "rule":
            rules.append(payload)
        elif kind == "dark":
            dark[token] += n
        elif kind == "marker":
            markers[token] += n
        elif kind == "silent":
            silent[token] += n
        else:
            unknown[token] += n
            unknown_reasons[token] = payload

    css = render_css(rules)
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(css)
    rule_lines = css.count("\n")

    collisions = collision_check(set(counts), output_path)
    collision_info = []
    for token, path, snippet in collisions:
        kind, payload = classify_token(token)
        ours = payload.decls if kind == "rule" else []
        body = snippet[snippet.find("{") + 1:snippet.rfind("}")]
        site_props = {p.strip().split(":")[0].strip()
                      for p in body.split(";") if ":" in p}
        same = (bool(ours) and site_props ==
                {p for p, _ in ours} and all(
                    f"{p}: {v}" in " ".join(body.split())
                    for p, v in ours))
        collision_info.append((token, path, snippet, same, ours))

    print(f"scanned {stats['files']} files under "
          + ", ".join(str(d) for d in input_dirs))
    print(f"class-list literals accepted: {stats['literals']}")
    print(f"tokens processed: {total} occurrences, "
          f"{len(counts)} unique")
    print(f"rules emitted: {len(rules)} "
          f"(output: {output_path}, {rule_lines} lines)")
    print(f"dark: variants discarded: {sum(dark.values())} occurrences, "
          f"{len(dark)} unique")
    if dark:
        for t in sorted(dark):
            print(f"  dark: {t} x{dark[t]}")
    print(f"marker tokens skipped (no rule, not unknown): "
          f"{sum(markers.values())} occurrences, {len(markers)} unique")
    if markers:
        for t in sorted(markers):
            print(f"  marker: {t} x{markers[t]}")
    js_total = (sum(stats["js_singletons"].values())
                + sum(stats["js_fragments"].values()))
    print(f"JS fragments skipped silently: {js_total} occurrences")
    if stats["js_singletons"]:
        for t in sorted(stats["js_singletons"]):
            print(f"  js-singleton: {t} "
                  f"x{stats['js_singletons'][t]}")
    if stats["js_fragments"]:
        for t in sorted(stats["js_fragments"]):
            print(f"  js-fragment: {t} x{stats['js_fragments'][t]}")
    print(f"unknown tokens: {sum(unknown.values())} occurrences, "
          f"{len(unknown)} unique")
    if unknown:
        for t in sorted(unknown):
            print(f"  UNKNOWN: {t} x{unknown[t]} "
                  f"({unknown_reasons[t]})")
    print(f"collisions with site CSS: {len(collision_info)}")
    if collision_info:
        for token, path, snippet, same, ours in collision_info:
            verdict = ("SAME MEANING (coexist)"
                       if same else
                       "DIFFERENT MEANING — needs a human decision, "
                       "do not rename unilaterally")
            print(f"  COLLISION: .{token} in {path}: {verdict}")
            print(f"    site: {snippet}")
            if ours:
                print(f"    ours: {_decls_text(ours)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
