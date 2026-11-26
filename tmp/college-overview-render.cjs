"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// tmp/render-college-overview.tsx
var render_college_overview_exports = {};
__export(render_college_overview_exports, {
  render: () => render
});
module.exports = __toCommonJS(render_college_overview_exports);
var import_react23 = require("react");
var import_server = require("react-dom/server");
var import_react_query4 = require("@tanstack/react-query");

// client/src/app/platform/colleges/[id]/Overview.tsx
var import_react_query3 = require("@tanstack/react-query");
var import_react22 = require("react");

// client/src/components/ui/Button.tsx
var import_link = __toESM(require("next/link"));
var import_react = require("react");

// client/src/lib/format.ts
var TZ = "Asia/Kolkata";
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function parts(iso, tz) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "numeric", year: "numeric" }).formatToParts(new Date(iso));
  const get = (t) => Number(p.find((x) => x.type === t)?.value);
  return { day: get("day"), month: get("month"), year: get("year") };
}
var fmt = {
  int: (n) => n == null ? "\u2014" : Math.round(n).toLocaleString("en-IN"),
  inr: (n) => n == null ? "\u2014" : `\u20B9${Math.round(n).toLocaleString("en-IN")}`,
  inrShort(n) {
    if (n == null) return "\u2014";
    if (n >= 1e7) return `\u20B9${(n / 1e7).toFixed(2)} Cr`;
    if (n >= 1e5) return `\u20B9${(n / 1e5).toFixed(n >= 1e6 ? 1 : 2)} L`;
    return fmt.inr(n);
  },
  pct: (n, digits = 0) => `${(n * 100).toFixed(digits)}%`,
  /** 1 Oct */
  day: (iso, tz = TZ) => {
    if (!iso) return "\u2014";
    const p = parts(iso, tz);
    return `${p.day} ${MONTHS[p.month - 1]}`;
  },
  /** 01 Oct (mono columns) */
  dayPad: (iso, tz = TZ) => {
    const p = parts(iso, tz);
    return `${String(p.day).padStart(2, "0")} ${MONTHS[p.month - 1]}`;
  },
  /** 30 Sep 2027 */
  date: (iso, tz = TZ) => {
    if (!iso) return "\u2014";
    const p = parts(iso, tz);
    return `${p.day} ${MONTHS[p.month - 1]} ${p.year}`;
  },
  /** 1 Oct, 2:06 PM */
  dayTime: (iso, tz = TZ) => iso ? `${fmt.day(iso, tz)}, ${fmt.time12(iso, tz)}` : "\u2014",
  /** 2:06 PM */
  time12: (iso, tz = TZ) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }).format(new Date(iso)),
  /** 14:06 */
  time: (iso, tz = TZ) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: tz }).format(new Date(iso)),
  /** Thursday, 1 October */
  longDay: (iso, tz = TZ) => `${new Intl.DateTimeFormat("en-GB", { weekday: "long", timeZone: tz }).format(new Date(iso))}, ${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: tz }).format(new Date(iso))}`,
  /** "Now", "20m", "3h", "1d" relative to `now` */
  ago(iso, now) {
    if (!iso) return "\u2014";
    const s = (new Date(now).getTime() - new Date(iso).getTime()) / 1e3;
    if (s < 120) return "Now";
    if (s < 3600) return `${Math.floor(s / 60)}m`;
    if (s < 86400) return `${Math.floor(s / 3600)}h`;
    if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
    return fmt.day(iso);
  },
  days(n) {
    return `${n} day${n === 1 ? "" : "s"}`;
  },
  /** A time of day kept as "HH:MM" → "2:30 PM" ('' stays ''). */
  clock(hhmm) {
    const m = hhmm ? /^(\d{1,2}):(\d{2})/.exec(hhmm) : null;
    if (!m) return hhmm ?? "";
    const h = Number(m[1]) % 24;
    return `${(h + 11) % 12 + 1}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
  },
  /** "10:00 AM – 11:30 AM", or just the start when there's no end. */
  clockRange(start, end) {
    return start ? `${fmt.clock(start)}${end ? ` \u2013 ${fmt.clock(end)}` : ""}` : "";
  },
  plural(n, one, many) {
    return `${fmt.int(n)} ${n === 1 ? one : many ?? `${one}s`}`;
  },
  initials(name) {
    const w = name.replace(/^(Dr|Mr|Ms|Mrs|Prof)\.?\s+/i, "").replace(/[^A-Za-z ]/g, " ").split(/\s+/).filter(Boolean);
    return ((w[0]?.[0] ?? "") + (w[1]?.[0] ?? "")).toUpperCase();
  },
  greeting(iso, tz = TZ) {
    const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: tz }).format(new Date(iso)));
    return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  }
};
function cx(...parts2) {
  return parts2.filter(Boolean).join(" ");
}

// client/src/lib/icons.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var I = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.35-4.35",
  plus: "M12 5v14M5 12h14",
  x: "M18 6 6 18M6 6l12 12",
  check: "M20 6 9 17l-5-5",
  minus: "M5 12h14",
  play: "M7 4v16l13-8z",
  pause: "M8 4v16M16 4v16",
  back10: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5",
  on10: "M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5",
  volume: "M11 5 6 9H3v6h3l5 4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13",
  volumeOff: "M11 5 6 9H3v6h3l5 4zM22 9l-6 6M16 9l6 6",
  expand: "M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3",
  shrink: "M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3",
  chevUp: "m6 15 6-6 6 6",
  chevDown: "m6 9 6 6 6-6",
  chevRight: "m9 6 6 6-6 6",
  chevLeft: "m15 6-6 6 6 6",
  chevUpDown: "m7 15 5 5 5-5M7 9l5-5 5 5",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  filter: "M3 6h18M6 12h12M10 18h4",
  columns: "M4 4h16v16H4zM10 4v16M16 4v16",
  /** Sidebar open / close (a panel with its side rail). */
  sidebar: "M3 4h18v16H3zM9 4v16",
  density: "M4 6h16M4 12h16M4 18h16",
  external: "M15 3h6v6M10 14 21 3M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6",
  mail: "M4 4h16v16H4zM22 6l-10 7L2 6",
  phone: "M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z",
  person: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  tree: "M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  nav: "M5 12h14M13 6l6 6-6 6",
  arrange: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  building: "M4 21V5l8-3 8 3v16M9 21v-4h6v4M2 21h20",
  circlePlus: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 8v8M8 12h8",
  warn: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16v-4M12 8h.01",
  lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
  logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
  user: "M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM20 21a8 8 0 0 0-16 0",
  swap: "M16 3l4 4-4 4M20 7H4M8 21l-4-4 4-4M4 17h16",
  history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 3",
  dots: "M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  trash: "M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6",
  folder: "M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  folderPlus: "M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v6M9 14h6",
  folderUp: "M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 17v-6M9 14l3-3 3 3",
  calendar: "M3 5h18v16H3zM16 3v4M8 3v4M3 10h18",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  bag: "M3 7h18v13H3zM8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2",
  sparkle: "M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  chart: "M3 3v18h18M8 17v-6M13 17V7M18 17v-3",
  tag: "M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  globe: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z",
  pin: "M12 22s7-6.1 7-12a7 7 0 0 0-14 0c0 5.9 7 12 7 12zM12 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  flag: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7",
  arrowLeft: "M19 12H5M12 19l-7-7 7-7",
  arrowRight: "M5 12h14M12 5l7 7-7 7",
  /** An exercise by what's in it: MCQ (a ticked list), programs (</> in a square), both (a laptop). */
  quiz: "M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7.5 8l1.2 1.2L11 7M7.5 12.5l1.2 1.2 2.3-2.2M7.5 17l1.2 1.2 2.3-2.2M13.5 8.5H17M13.5 13H17M13.5 17.5H17",
  squareCode: "M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM10 9l-3 3 3 3M14 9l3 3-3 3",
  laptop: "M5 5h14a1 1 0 0 1 1 1v10H4V6a1 1 0 0 1 1-1zM2 19.5h20M4 16l-2 3.5M20 16l2 3.5",
  circleCheck: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM8.5 12.2l2.4 2.4 4.6-4.9",
  /** A graduation cap: programme, batch and semester. */
  cap: "M21.4 10.9a1 1 0 0 0 0-1.8L12.8 5.2a2 2 0 0 0-1.6 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0zM22 10v6M6 12.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5",
  /** Fold a side panel away (|<) / bring it back (>|). */
  collapseLeft: "M6 5v14M18 6l-6 6 6 6",
  expandRight: "M18 5v14M6 6l6 6-6 6",
  // A Learning tabs course's learning styles: Learn … Mock.
  book: "M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z",
  help: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
  layers: "M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5",
  rotate: "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5",
  image: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM21 15l-3.1-3.1a2 2 0 0 0-2.8 0L6 21",
  code: "M16 18l6-6-6-6M8 6l-6 6 6 6M14 4l-4 16",
  trophy: "M6 9H4.5a2.5 2.5 0 0 1 0-5H6M18 9h1.5a2.5 2.5 0 0 0 0-5H18M4 22h16M10 14.7V17c0 .6-.5 1-1 1.2C7.9 18.8 7 20.2 7 22M14 14.7V17c0 .6.5 1 1 1.2 1.1.6 2 2 2 3.8M18 2H6v7a6 6 0 0 0 12 0z",
  brain: "M12 5a3 3 0 1 0-6 .1 4 4 0 0 0-2.5 5.8 4 4 0 0 0 .6 6.6A4 4 0 1 0 12 18zM12 5a3 3 0 1 1 6 .1 4 4 0 0 1 2.5 5.8 4 4 0 0 1-.6 6.6A4 4 0 1 1 12 18zM15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4M17.6 6.5a3 3 0 0 0 .4-1.4M6 5.1a3 3 0 0 0 .4 1.4M3.5 10.9a4 4 0 0 1 .6-.4M19.9 10.5a4 4 0 0 1 .6.4M6 18a4 4 0 0 1-2-.5M20 17.5a4 4 0 0 1-2 .5",
  dumbbell: "M5 8.5A1.5 1.5 0 0 1 6.5 7A1.5 1.5 0 0 1 8 8.5v7A1.5 1.5 0 0 1 6.5 17A1.5 1.5 0 0 1 5 15.5zM16 8.5A1.5 1.5 0 0 1 17.5 7A1.5 1.5 0 0 1 19 8.5v7a1.5 1.5 0 0 1-1.5 1.5A1.5 1.5 0 0 1 16 15.5zM8 12h8M2.5 12H5M19 12h2.5M2.5 10v4M21.5 10v4",
  copy: "M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2",
  clipboard: "M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M12 11h4M12 16h4M8 11h.01M8 16h.01"
};
function Icon({ d, name, size = 16, className = "", style, strokeWidth }) {
  const path = d ?? (name ? I[name] : "");
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("svg", { viewBox: "0 0 24 24", "aria-hidden": "true", className: `ico ${className}`, style: { width: size, height: size, ...strokeWidth ? { strokeWidth } : {}, ...style }, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: path }) });
}

// client/src/components/ui/Button.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var base = "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-7 border font-medium transition-[background,border-color,color] duration-100 cursor-pointer select-none disabled:cursor-not-allowed disabled:opacity-45 focus-visible:shadow-focus";
var variants = {
  default: "bg-white border-control text-ink hover:bg-hover hover:border-control-hover",
  primary: "bg-ink border-ink text-white hover:bg-ink-hover hover:border-ink-hover",
  ghost: "bg-transparent border-transparent text-ink hover:bg-shell",
  danger: "bg-white border-control text-danger hover:bg-danger-wash hover:border-danger/40",
  link: "bg-transparent border-transparent text-accent hover:underline px-0! h-auto!"
};
var sizes = {
  md: "h-8 px-3 text-13",
  sm: "h-7 px-2.5 text-125",
  lg: "h-10 px-4 text-14 rounded-9",
  icon: "h-7 w-7 p-0 text-13"
};
var Button = (0, import_react.forwardRef)(function Button2({ variant = "default", size = "md", icon, iconRight, loading, children, className, disabled, type = "button", ...rest }, ref) {
  const iconSize = size === "sm" || size === "icon" ? 14 : 14;
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("button", { ref, type, disabled: disabled || loading, "aria-busy": loading || void 0, className: cx(base, variants[variant], sizes[size], className), ...rest, children: [
    loading ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Spinner, {}) : icon ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { name: icon, size: iconSize }) : null,
    children,
    iconRight && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(Icon, { name: iconRight, size: 12 })
  ] });
});
function Spinner({ size = 14, className }) {
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("svg", { viewBox: "0 0 24 24", width: size, height: size, className: cx("animate-spin", className), "aria-hidden": "true", children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("circle", { cx: "12", cy: "12", r: "9", fill: "none", stroke: "currentColor", strokeOpacity: ".25", strokeWidth: "2.5" }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("path", { d: "M21 12a9 9 0 0 0-9-9", fill: "none", stroke: "currentColor", strokeWidth: "2.5", strokeLinecap: "round" })
  ] });
}

// client/src/components/ui/Input.tsx
var import_react2 = require("react");
var import_jsx_runtime3 = require("react/jsx-runtime");
var control = "h-9 w-full rounded-7 border border-control bg-white px-2.5 text-135 text-ink transition-[border-color,box-shadow] duration-100 placeholder:text-ink-4 focus:border-accent focus:shadow-focus-soft focus:outline-none disabled:bg-subtle disabled:text-ink-3";
var Input = (0, import_react2.forwardRef)(function Input2({ className, mono, invalid, valid, ...rest }, ref) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
    "input",
    {
      ref,
      "aria-invalid": invalid || void 0,
      className: cx(control, mono && "font-mono text-13", invalid && "border-danger! focus:shadow-[0_0_0_3px_rgba(180,35,24,.14)]!", valid && "border-accent", className),
      ...rest
    }
  );
});
var Textarea = (0, import_react2.forwardRef)(function Textarea2({ className, invalid, ...rest }, ref) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("textarea", { ref, "aria-invalid": invalid || void 0, className: cx(control, "h-auto min-h-[84px] py-2 leading-normal", invalid && "border-danger!", className), ...rest });
});
var Select = (0, import_react2.forwardRef)(function Select2({ className, invalid, mono, children, ...rest }, ref) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: cx("relative", className), children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("select", { ref, "aria-invalid": invalid || void 0, className: cx(control, "appearance-none pr-8", mono && "font-mono text-13", invalid && "border-danger!"), ...rest, children }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Icon, { name: "chevDown", size: 14, className: "pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-4" })
  ] });
});
var PrefixedInput = (0, import_react2.forwardRef)(function PrefixedInput2({ prefix, className, invalid, ...rest }, ref) {
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: cx("flex max-w-[320px] overflow-hidden rounded-7 border border-control focus-within:border-accent focus-within:shadow-focus-soft", invalid && "border-danger", className), children: [
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "flex items-center border-r border-control bg-subtle px-2.5 font-mono text-13", children: prefix }),
    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("input", { ref, className: "h-[34px] w-full border-none px-2.5 font-mono text-13 outline-none", ...rest })
  ] });
});

// client/src/components/ui/Controls.tsx
var import_react3 = require("react");
var import_jsx_runtime4 = require("react/jsx-runtime");

// client/src/components/ui/Feedback.tsx
var import_jsx_runtime5 = require("react/jsx-runtime");
function Skeleton({ w = "100%", h = 10, round, className, style }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { "aria-hidden": "true", className: cx("skel block", round && "rounded-full!", className), style: { width: w, height: h, ...style } });
}
function SkeletonLines({ rows = 4, className }) {
  const widths = ["62%", "48%", "56%", "40%", "52%", "45%"];
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: cx("flex flex-col gap-3", className), "aria-busy": "true", "aria-label": "Loading", children: Array.from({ length: rows }, (_, i) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Skeleton, { w: widths[i % widths.length], h: 12 }, i)) });
}
function ErrorState({ title = "Couldn\u2019t load this", message, onRetry }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "flex flex-col items-center gap-2 py-12 text-center", role: "alert", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("h3", { className: "text-15 font-semibold", children: title }),
    message && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { className: "max-w-[360px] text-13 text-ink-3", children: message }),
    onRetry && /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("button", { type: "button", onClick: onRetry, className: "mt-1 h-8 rounded-7 border border-control bg-white px-3 text-13 font-medium hover:bg-hover", children: "Try again" })
  ] });
}

// client/src/components/ui/Table.tsx
var import_react4 = require("react");
var import_jsx_runtime6 = require("react/jsx-runtime");

// client/src/components/ui/Drawer.tsx
var import_react9 = require("react");
var import_react_dom2 = require("react-dom");

// client/src/components/ui/CloseButton.tsx
var import_jsx_runtime7 = require("react/jsx-runtime");

// client/src/components/ui/discard.ts
var import_react8 = require("react");

// client/src/components/ui/Confirm.tsx
var import_react7 = require("react");

// client/src/components/ui/Dialog.tsx
var import_react6 = require("react");
var import_react_dom = require("react-dom");

// client/src/components/ui/overlay.ts
var import_react5 = require("react");

// client/src/components/ui/Dialog.tsx
var import_jsx_runtime8 = require("react/jsx-runtime");

// client/src/components/ui/Confirm.tsx
var import_jsx_runtime9 = require("react/jsx-runtime");
var Ask = (0, import_react7.createContext)(async (o) => typeof window !== "undefined" && window.confirm(typeof o.title === "string" ? o.title : "Are you sure?"));

// client/src/components/ui/Drawer.tsx
var import_jsx_runtime10 = require("react/jsx-runtime");

// client/src/components/ui/Toast.tsx
var import_react10 = require("react");
var import_jsx_runtime11 = require("react/jsx-runtime");
var Ctx = (0, import_react10.createContext)(null);

// client/src/components/ui/Nav.tsx
var import_react11 = require("react");
var import_jsx_runtime12 = require("react/jsx-runtime");

// client/src/components/ui/FilterPanel.tsx
var import_jsx_runtime13 = require("react/jsx-runtime");

// client/src/components/ui/CommandMenu.tsx
var import_react12 = require("react");
var import_react_dom3 = require("react-dom");
var import_jsx_runtime14 = require("react/jsx-runtime");

// client/src/components/ui/Inspector.tsx
var import_jsx_runtime15 = require("react/jsx-runtime");

// client/src/components/ui/ComboSelect.tsx
var import_react13 = require("react");
var import_jsx_runtime16 = require("react/jsx-runtime");

// client/src/components/ui/Popover.tsx
var import_react14 = require("react");
var import_react_dom4 = require("react-dom");
var import_jsx_runtime17 = require("react/jsx-runtime");

// client/src/components/ui/NamePicker.tsx
var import_react_query = require("@tanstack/react-query");
var import_react15 = require("react");

// client/src/lib/api.ts
var ApiError = class extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
  status;
  code;
  details;
  /** Field errors from VALIDATION_FAILED → { path: message } */
  get fieldErrors() {
    if (!Array.isArray(this.details)) return {};
    const out = {};
    for (const d of this.details) if (d.path && d.message) out[d.path] = d.message;
    return out;
  }
};
function qs(query) {
  if (!query) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === void 0 || v === null || v === "") continue;
    p.set(k, Array.isArray(v) ? v.join(",") : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}
async function request(method, path, body, query) {
  const isForm = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await fetch(`/api${path}${qs(query)}`, {
    method,
    credentials: "include",
    headers: body && !isForm ? { "Content-Type": "application/json" } : void 0,
    body: body === void 0 ? void 0 : isForm ? body : JSON.stringify(body)
  });
  if (res.status === 204) return void 0;
  const ct = res.headers.get("content-type") ?? "";
  const data = ct.includes("application/json") ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    const e = data ?? null;
    throw new ApiError(res.status, e?.error?.code ?? e?.code ?? "ERROR", e?.error?.message ?? e?.message ?? "Something went wrong", e?.error?.details ?? null);
  }
  return data;
}
var api = {
  get: (path, query) => request("GET", path, void 0, query),
  post: (path, body) => request("POST", path, body ?? {}),
  put: (path, body) => request("PUT", path, body ?? {}),
  patch: (path, body) => request("PATCH", path, body ?? {}),
  del: (path, body) => request("DELETE", path, body),
  upload: (path, form) => request("POST", path, form),
  url: (path, query) => `/api${path}${qs(query)}`
};

// client/src/components/ui/NamePicker.tsx
var import_jsx_runtime18 = require("react/jsx-runtime");

// client/src/components/ui/MultiSelect.tsx
var import_react16 = require("react");
var import_jsx_runtime19 = require("react/jsx-runtime");

// client/src/components/ui/SearchSelect.tsx
var import_react17 = require("react");
var import_jsx_runtime20 = require("react/jsx-runtime");

// client/src/components/ui/PersonPhoto.tsx
var import_react18 = require("react");
var import_jsx_runtime21 = (
  // eslint-disable-next-line @next/next/no-img-element
  require("react/jsx-runtime")
);

// client/src/components/ui/TimeInput.tsx
var import_jsx_runtime22 = require("react/jsx-runtime");

// client/src/components/ui/CreatedStamp.tsx
var import_react_query2 = require("@tanstack/react-query");
var import_react19 = require("react");
var import_jsx_runtime23 = require("react/jsx-runtime");
var TZ2 = "Asia/Kolkata";
var dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: TZ2 });
var dateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ2 });
var timeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true, timeZone: TZ2 });
var shortTime = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: TZ2 });
var shortDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: TZ2 });

// client/src/components/ui/CountUp.tsx
var import_react20 = require("react");
var import_jsx_runtime24 = require("react/jsx-runtime");

// client/src/components/ui/Sparkline.tsx
var import_jsx_runtime25 = require("react/jsx-runtime");
function Sparkline({ values, width = 96, height = 28, color = "#1D5D52", label }) {
  if (values.length < 2) return /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("svg", { width, height, "aria-hidden": "true" });
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1) * width).toFixed(1)},${(height - 4 - (v - min) / span * (height - 8)).toFixed(1)}`).join(" ");
  return /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("svg", { viewBox: `0 0 ${width} ${height}`, width, height, fill: "none", stroke: color, strokeWidth: "1.6", role: "img", "aria-label": label ?? "Trend", children: /* @__PURE__ */ (0, import_jsx_runtime25.jsx)("polyline", { points: pts }) });
}

// client/src/app/platform/colleges/[id]/OverviewCharts.tsx
var import_react21 = require("react");

// client/src/app/platform/colleges/[id]/OverviewCharts.module.css
var OverviewCharts_default = {
  card: "OverviewCharts_card",
  header: "OverviewCharts_header",
  ranges: "OverviewCharts_ranges",
  chart: "OverviewCharts_chart",
  dataDetails: "OverviewCharts_dataDetails",
  modulePicker: "OverviewCharts_modulePicker",
  summary: "OverviewCharts_summary",
  mainStat: "OverviewCharts_mainStat",
  secondaryStat: "OverviewCharts_secondaryStat",
  chartReadout: "OverviewCharts_chartReadout",
  legend: "OverviewCharts_legend",
  readoutDivider: "OverviewCharts_readoutDivider",
  plot: "OverviewCharts_plot",
  yAxis: "OverviewCharts_yAxis",
  xAxis: "OverviewCharts_xAxis",
  selectedPoint: "OverviewCharts_selectedPoint",
  tableScroll: "OverviewCharts_tableScroll",
  noSignIns: "OverviewCharts_noSignIns",
  empty: "OverviewCharts_empty",
  moduleSection: "OverviewCharts_moduleSection",
  moduleHeader: "OverviewCharts_moduleHeader",
  moduleEyebrow: "OverviewCharts_moduleEyebrow",
  moduleBody: "OverviewCharts_moduleBody",
  moduleValue: "OverviewCharts_moduleValue",
  bars: "OverviewCharts_bars",
  bar: "OverviewCharts_bar",
  barEmpty: "OverviewCharts_barEmpty",
  moduleNote: "OverviewCharts_moduleNote",
  srOnly: "OverviewCharts_srOnly"
};

// client/src/app/platform/colleges/[id]/OverviewCharts.tsx
var import_jsx_runtime26 = require("react/jsx-runtime");
var RANGES = [7, 14, 30];
var W = 760;
var H = 220;
var LEFT = 0;
var RIGHT = 0;
var TOP = 12;
var BOTTOM = 12;
function OverviewCharts({ daily, modules }) {
  const id = (0, import_react21.useId)().replace(/:/g, "");
  const [range, setRange] = (0, import_react21.useState)(30);
  const [selected, setSelected] = (0, import_react21.useState)(null);
  const reporting = modules.filter((m) => m.insights && (m.status !== "off" || m.insights.activity.points.some((v) => v > 0)));
  const [moduleKey, setModuleKey] = (0, import_react21.useState)("");
  const chosenModule = reporting.find((m) => m.key === moduleKey) ?? reporting[0];
  const points = daily.slice(-range);
  const values = points.map((p) => p.signIns);
  const peak = Math.max(0, ...values);
  const average = values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : 0;
  const latest = points.at(-1);
  const selectedIndex = Math.min(Math.max(selected ?? points.length - 1, 0), points.length - 1);
  const current = points[selectedIndex];
  const topValue = niceCeiling(peak);
  const chartWidth = W - LEFT - RIGHT;
  const base2 = H - BOTTOM;
  const x = (i) => LEFT + (points.length > 1 ? i / (points.length - 1) * chartWidth : chartWidth / 2);
  const y = (value) => base2 - value / topValue * (base2 - TOP);
  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(2)},${y(p.signIns).toFixed(2)}`).join(" ");
  const area = points.length ? `${line} L${x(points.length - 1)},${base2} L${x(0)},${base2} Z` : "";
  const tickIndices = [.../* @__PURE__ */ new Set([0, Math.floor((points.length - 1) / 3), Math.floor((points.length - 1) * 2 / 3), points.length - 1])].filter((i) => i >= 0);
  const modulePoints = chosenModule?.insights?.activity.points.slice(-range) ?? [];
  const moduleTotal = modulePoints.reduce((sum, n) => sum + n, 0);
  const modulePeak = Math.max(1, ...modulePoints);
  const moduleActivity = chosenModule?.insights?.activity;
  function chartKey(e) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) || !points.length) return;
    e.preventDefault();
    setSelected(e.key === "Home" ? 0 : e.key === "End" ? points.length - 1 : Math.max(0, Math.min(points.length - 1, selectedIndex + (e.key === "ArrowLeft" ? -1 : 1))));
  }
  return /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("section", { className: OverviewCharts_default.card, "aria-labelledby": `${id}-heading`, children: [
    /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("header", { className: OverviewCharts_default.header, children: [
      /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("h3", { id: `${id}-heading`, children: "Platform engagement" }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("p", { children: "Unique people signing in each day" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: OverviewCharts_default.ranges, role: "group", "aria-label": "Engagement date range", children: RANGES.map((days) => /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("button", { type: "button", "aria-pressed": range === days, onClick: () => {
        setRange(days);
        setSelected(null);
      }, children: [
        days,
        " days"
      ] }, days)) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.summary, children: [
      /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.mainStat, children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { children: latest ? fmt.int(latest.signIns) : "\u2014" }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("span", { children: [
          "Latest day",
          latest ? ` \xB7 ${fmt.day(latest.date)}` : ""
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.secondaryStat, children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("b", { children: points.length ? fmt.int(average) : "\u2014" }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { children: "Daily average" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.secondaryStat, children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("b", { children: points.length ? fmt.int(peak) : "\u2014" }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { children: "Peak day" })
      ] })
    ] }),
    points.length ? /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)(import_jsx_runtime26.Fragment, { children: [
      /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.chartReadout, "aria-live": "polite", "aria-atomic": "true", children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("span", { className: OverviewCharts_default.legend, children: [
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("i", {}),
          " Daily sign-ins"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { children: current && /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)(import_jsx_runtime26.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("b", { children: fmt.day(current.date) }),
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { className: OverviewCharts_default.readoutDivider, children: "/" }),
          fmt.int(current.signIns),
          " ",
          current.signIns === 1 ? "person" : "people"
        ] }) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.chart, tabIndex: 0, role: "group", "aria-label": "Daily sign-ins chart", "aria-describedby": `${id}-instructions`, onKeyDown: chartKey, onMouseLeave: () => setSelected(null), children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { className: OverviewCharts_default.srOnly, id: `${id}-instructions`, children: "Use Left and Right arrow keys to explore each day. Home selects the first day and End selects the last day. A data table is available below." }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: OverviewCharts_default.yAxis, "aria-hidden": "true", children: [4, 3, 2, 1, 0].map((i) => /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { style: { top: `${y(topValue / 4 * i) / H * 100}%` }, children: fmt.int(topValue / 4 * i) }, i)) }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.plot, children: [
          /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("svg", { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true", children: [
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("defs", { children: /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("linearGradient", { id: `${id}-fill`, x1: "0", y1: "0", x2: "0", y2: "1", children: [
              /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("stop", { offset: "0%", stopColor: "#10a583", stopOpacity: ".18" }),
              /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("stop", { offset: "100%", stopColor: "#10a583", stopOpacity: ".015" })
            ] }) }),
            [0, 1, 2, 3, 4].map((i) => {
              const val = topValue / 4 * i;
              return /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("line", { x1: LEFT, x2: W - RIGHT, y1: y(val), y2: y(val), stroke: "#e9edf2", strokeDasharray: i ? "3 5" : void 0, vectorEffect: "non-scaling-stroke" }, i);
            }),
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("path", { d: area, fill: `url(#${id}-fill)` }),
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("path", { d: line, fill: "none", stroke: "#079879", strokeWidth: "2.8", strokeLinejoin: "round", strokeLinecap: "round", vectorEffect: "non-scaling-stroke" }),
            current && /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("line", { x1: x(selectedIndex), x2: x(selectedIndex), y1: TOP, y2: base2, stroke: "#05977a", strokeOpacity: ".28", strokeDasharray: "4 4", vectorEffect: "non-scaling-stroke" }),
            points.map((p, i) => {
              const half = chartWidth / Math.max(points.length - 1, 1) / 2;
              const start = Math.max(LEFT, x(i) - half);
              return /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("rect", { x: start, y: TOP - 7, width: Math.min(W - RIGHT, x(i) + half) - start, height: base2 - TOP + 14, fill: "transparent", onPointerEnter: () => setSelected(i), onClick: () => setSelected(i) }, p.date);
            })
          ] }),
          current && /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { "aria-hidden": "true", className: OverviewCharts_default.selectedPoint, style: { left: `${x(selectedIndex) / W * 100}%`, top: `${y(current.signIns) / H * 100}%` } })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: OverviewCharts_default.xAxis, "aria-hidden": "true", children: tickIndices.map((i) => /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { style: { left: `${x(i) / W * 100}%`, transform: points.length === 1 ? "translateX(-50%)" : i === 0 ? "none" : i === points.length - 1 ? "translateX(-100%)" : "translateX(-50%)" }, children: fmt.day(points[i]?.date) }, i)) })
      ] }),
      peak === 0 && /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("p", { className: OverviewCharts_default.noSignIns, children: "No sign-ins recorded in this period." }),
      /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("details", { className: OverviewCharts_default.dataDetails, children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("summary", { children: "View daily data" }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: OverviewCharts_default.tableScroll, children: /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("table", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("caption", { className: OverviewCharts_default.srOnly, children: "Daily unique sign-ins over the selected period" }),
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("thead", { children: /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("th", { scope: "col", children: "Date" }),
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("th", { scope: "col", children: "People signed in" })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("tbody", { children: points.map((p) => /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("tr", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("th", { scope: "row", children: fmt.date(p.date) }),
            /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("td", { children: fmt.int(p.signIns) })
          ] }, p.date)) })
        ] }) })
      ] })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: OverviewCharts_default.empty, children: "Engagement data will appear when people start signing in." }),
    chosenModule && moduleActivity && /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.moduleSection, children: [
      /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.moduleHeader, children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { className: OverviewCharts_default.moduleEyebrow, children: "Module activity" }),
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("p", { children: moduleActivity.label })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("label", { className: OverviewCharts_default.modulePicker, children: [
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("span", { className: OverviewCharts_default.srOnly, children: "Module activity to display" }),
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("select", { value: chosenModule.key, onChange: (e) => setModuleKey(e.target.value), children: reporting.map((m) => /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("option", { value: m.key, children: m.shortName || m.name }, m.key)) }),
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("svg", { viewBox: "0 0 16 16", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("path", { d: "m4 6 4 4 4-4" }) })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.moduleBody, children: [
        /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("div", { className: OverviewCharts_default.moduleValue, children: [
          /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("b", { children: fmt.int(moduleTotal) }),
          /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("span", { children: [
            moduleActivity.unit[moduleTotal === 1 ? 0 : 1],
            /* @__PURE__ */ (0, import_jsx_runtime26.jsxs)("small", { children: [
              "over ",
              Math.min(range, modulePoints.length),
              " days"
            ] })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: OverviewCharts_default.bars, role: "img", "aria-label": `${chosenModule.name}: ${fmt.int(moduleTotal)} ${moduleActivity.unit[moduleTotal === 1 ? 0 : 1]} over ${modulePoints.length} days`, children: modulePoints.map((value, i) => {
          const date = daily[daily.length - modulePoints.length + i]?.date;
          return /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("div", { className: cx(OverviewCharts_default.bar, value === 0 && OverviewCharts_default.barEmpty), style: { height: `${Math.max(5, value / modulePeak * 100)}%` }, title: `${date ? fmt.day(date) : `Day ${i + 1}`}: ${fmt.int(value)} ${moduleActivity.unit[value === 1 ? 0 : 1]}` }, i);
        }) })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime26.jsx)("p", { className: OverviewCharts_default.moduleNote, children: "Activity is measured separately for each module." })
    ] })
  ] });
}
function niceCeiling(value) {
  if (value <= 4) return 4;
  const step = Math.max(1, 10 ** Math.floor(Math.log10(value / 4)));
  return Math.ceil(value / (step * 4)) * step * 4;
}

// client/src/app/platform/colleges/[id]/Overview.module.css
var Overview_default = {
  overview: "Overview_overview",
  card: "Overview_card",
  textButton: "Overview_textButton",
  attention: "Overview_attention",
  attentionHeading: "Overview_attentionHeading",
  attentionIcon: "Overview_attentionIcon",
  attentionItems: "Overview_attentionItems",
  attentionItem: "Overview_attentionItem",
  alertMark: "Overview_alertMark",
  alertDanger: "Overview_alertDanger",
  metrics: "Overview_metrics",
  metric: "Overview_metric",
  metricTop: "Overview_metricTop",
  metricValue: "Overview_metricValue",
  metricDenominator: "Overview_metricDenominator",
  metricNote: "Overview_metricNote",
  metricAccent: "Overview_metricAccent",
  metricClickable: "Overview_metricClickable",
  analyticsGrid: "Overview_analyticsGrid",
  subscription: "Overview_subscription",
  cardHeading: "Overview_cardHeading",
  renewalHero: "Overview_renewalHero",
  label: "Overview_label",
  pill: "Overview_pill",
  success: "Overview_success",
  warning: "Overview_warning",
  danger: "Overview_danger",
  neutral: "Overview_neutral",
  subscriptionFacts: "Overview_subscriptionFacts",
  fact: "Overview_fact",
  capacity: "Overview_capacity",
  capacityLabel: "Overview_capacityLabel",
  progress: "Overview_progress",
  progressWarn: "Overview_progressWarn",
  dangerText: "Overview_dangerText",
  fullButton: "Overview_fullButton",
  outlineButton: "Overview_outlineButton",
  moduleSection: "Overview_moduleSection",
  sectionHeading: "Overview_sectionHeading",
  count: "Overview_count",
  requestCount: "Overview_requestCount",
  moduleToolbar: "Overview_moduleToolbar",
  filters: "Overview_filters",
  moduleSearch: "Overview_moduleSearch",
  moduleGrid: "Overview_moduleGrid",
  moduleCard: "Overview_moduleCard",
  moduleCardHeader: "Overview_moduleCardHeader",
  moduleIcon: "Overview_moduleIcon",
  trialNote: "Overview_trialNote",
  moduleMetrics: "Overview_moduleMetrics",
  moduleTrend: "Overview_moduleTrend",
  topDetails: "Overview_topDetails",
  topBar: "Overview_topBar",
  moduleFooter: "Overview_moduleFooter",
  moduleUnavailable: "Overview_moduleUnavailable",
  moduleOff: "Overview_moduleOff",
  historical: "Overview_historical",
  noModules: "Overview_noModules",
  bottomGrid: "Overview_bottomGrid",
  activity: "Overview_activity",
  timeline: "Overview_timeline",
  timelineIcon: "Overview_timelineIcon",
  teamIcon: "Overview_teamIcon",
  timelineContent: "Overview_timelineContent",
  teamLabel: "Overview_teamLabel",
  activityFooter: "Overview_activityFooter",
  contextStack: "Overview_contextStack",
  setup: "Overview_setup",
  contacts: "Overview_contacts",
  setupSummary: "Overview_setupSummary",
  setupSegments: "Overview_setupSegments",
  segmentDone: "Overview_segmentDone",
  setupNext: "Overview_setupNext",
  adminIdentity: "Overview_adminIdentity",
  avatar: "Overview_avatar",
  contactEmail: "Overview_contactEmail",
  contactEmpty: "Overview_contactEmpty",
  accountOwner: "Overview_accountOwner",
  overviewFooter: "Overview_overviewFooter",
  emptyState: "Overview_emptyState",
  refreshError: "Overview_refreshError",
  collegeHeader: "Overview_collegeHeader",
  collegeMark: "Overview_collegeMark",
  collegeIdentity: "Overview_collegeIdentity",
  collegeTitle: "Overview_collegeTitle",
  collegeMeta: "Overview_collegeMeta",
  collegeSince: "Overview_collegeSince",
  collegeTabs: "Overview_collegeTabs",
  overviewCanvas: "Overview_overviewCanvas"
};

// client/src/app/platform/colleges/[id]/Overview.tsx
var import_jsx_runtime27 = require("react/jsx-runtime");
var ACCOUNT = { ACTIVE: "Active", INVITED: "Invited", DISABLED: "Disabled", SUSPENDED: "Suspended" };
var MODULES = {
  lms: { color: "#5965c5", description: "Learning, coursework & attendance" },
  placement: { color: "#b66a38", description: "Recruitment, drives & student outcomes" },
  hall: { color: "#8562bd", description: "Spaces, reservations & approvals" },
  events: { color: "#b45482", description: "Campus events & participation" },
  hostel: { color: "#758b41", description: "Residences & hostel operations" },
  leave: { color: "#368697", description: "Leave requests & approvals" }
};
function destinationFor(text) {
  if (/licen[cs]e/i.test(text)) return { destination: "college", action: "Review capacity" };
  if (/renewal|subscription/i.test(text)) return { destination: "subscription", action: "Review subscription" };
  if (/college admin/i.test(text)) return { destination: "admin", action: "Review admin" };
  if (/nobody signed in/i.test(text)) return { destination: "activity", action: "View activity" };
  return { destination: "modules", action: "Review modules" };
}
function needsReview(m) {
  return m.status === "trialEnded" || m.failed || m.status !== "off" && !!m.insights && m.insights.activity.points.every((n) => n === 0);
}
function OverviewTab({ college: c, onNavigate }) {
  const qc = (0, import_react_query3.useQueryClient)();
  const q = (0, import_react_query3.useQuery)({ queryKey: ["platform", "college", c.id, "overview"], queryFn: () => api.get(`/platform/colleges/${c.id}/overview`) });
  const [filter, setFilter] = (0, import_react22.useState)("all");
  const [search, setSearch] = (0, import_react22.useState)("");
  const [allAlerts, setAllAlerts] = (0, import_react22.useState)(false);
  const searchId = (0, import_react22.useId)();
  const d = q.data;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (!d) return q.isError ? /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(ErrorState, { message: q.error.message, onRetry: () => q.refetch() }) : /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(OverviewSkeleton, {});
  const t = d.tiles;
  const subscribed = d.modules.filter((m) => m.status !== "off");
  const review = d.modules.filter(needsReview);
  const visible = d.modules.filter((m) => (filter === "all" || (filter === "subscribed" ? m.status !== "off" : needsReview(m))) && `${m.name} ${m.shortName}`.toLowerCase().includes(search.trim().toLowerCase()));
  const alerts = d.alerts.map((a) => ({ ...a, ...destinationFor(a.text) }));
  if (c.stage === "SUSPENDED") alerts.unshift({ text: "This college is suspended", tone: "danger", destination: "college", action: "Review college" });
  if (c.subscription && ["EXPIRED", "CANCELLED", "SUSPENDED"].includes(c.subscription.status) && !alerts.some((a) => /subscription/i.test(a.text))) alerts.unshift({ text: `Subscription is ${c.subscription.status.toLowerCase()}`, tone: "danger", destination: "subscription", action: "Review subscription" });
  if (!d.admin) alerts.push({ text: "No College Admin assigned", tone: "warn", destination: "admin", action: "Review admin" });
  else if (["DISABLED", "SUSPENDED"].includes(d.admin.status)) alerts.push({ text: `College Admin account is ${d.admin.status.toLowerCase()}`, tone: "danger", destination: "admin", action: "Review admin" });
  if (c.requests.length) alerts.push({ text: `${fmt.plural(c.requests.length, "module request")} awaiting review`, tone: "warn", destination: "modules", action: "Review requests" });
  alerts.sort((a, b) => Number(b.tone === "danger") - Number(a.tone === "danger"));
  const setupDone = c.setupSteps.filter((st) => st.done).length;
  const setupTotal = c.setupSteps.length;
  const setupPct = setupTotal ? Math.round(setupDone / setupTotal * 100) : 0;
  const nextSetup = c.setupSteps.find((st) => !st.done);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["platform", "college", c.id] });
  };
  return /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.overview, children: [
    q.isError && /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.refreshError, role: "alert", children: [
      "The latest refresh failed. Showing the last available data. ",
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", onClick: refresh, children: "Try again" })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("section", { className: Overview_default.metrics, "aria-label": "College key metrics", children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Metric, { icon: "cap", label: "Enrolled students", value: fmt.int(t.students), note: /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)(import_jsx_runtime27.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: fmt.int(t.staff) }),
        " faculty & staff"
      ] }) }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Metric, { icon: "chart", label: "Weekly active users", value: fmt.int(t.active7), note: "Distinct users active in the last 7 days", accent: true }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Metric, { icon: "layers", label: "Subscribed modules", value: /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)(import_jsx_runtime27.Fragment, { children: [
        subscribed.length,
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("span", { className: Overview_default.metricDenominator, children: [
          " / ",
          d.modules.length
        ] })
      ] }), note: /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)(import_jsx_runtime27.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: subscribed.filter((m) => m.status === "active").length }),
        " active \xB7 ",
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: subscribed.filter((m) => m.status === "trial").length }),
        " on trial"
      ] }), onClick: () => onNavigate("modules") }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Metric, { icon: "bag", label: "Annual contract value", value: t.acv === null ? "\u2014" : fmt.inrShort(t.acv), note: t.acv === null ? "No current quoted annual value" : "Quoted annual value, including GST", onClick: () => onNavigate("pricing"), title: t.acv == null ? void 0 : fmt.inr(t.acv) })
    ] }),
    alerts.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("section", { className: Overview_default.attention, "aria-label": "College attention summary", children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.attentionHeading, children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.attentionIcon, children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "warn", size: 20 }) }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("h3", { children: "Needs your attention" }),
        alerts.length > 2 && /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("button", { type: "button", className: Overview_default.textButton, onClick: () => setAllAlerts(!allAlerts), "aria-expanded": allAlerts, children: [
          allAlerts ? "Show less" : `View all ${alerts.length}`,
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: allAlerts ? "chevUp" : "chevDown", size: 14 })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.attentionItems, children: (allAlerts ? alerts : alerts.slice(0, 2)).map((alert) => /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.attentionItem, children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: cx(Overview_default.alertMark, alert.tone === "danger" && Overview_default.alertDanger), "aria-hidden": "true" }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("span", { children: [
          alert.tone === "danger" && /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: "sr-only", children: "Urgent: " }),
          alert.text
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", onClick: () => onNavigate(alert.destination), children: alert.action })
      ] }, alert.text)) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.analyticsGrid, children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(OverviewCharts, { daily: d.daily, modules: d.modules }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("section", { className: cx(Overview_default.card, Overview_default.subscription), "aria-labelledby": "subscription-heading", children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(CardHeading, { id: "subscription-heading", icon: "calendar", title: "Subscription", action: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", className: Overview_default.textButton, onClick: () => onNavigate("subscription"), children: "Manage" }) }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.renewalHero, children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.label, children: t.renewsIn == null ? "Term end date" : t.renewsIn < 0 ? "Subscription ended" : "Next renewal" }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("strong", { children: c.renewsOn ? fmt.date(c.renewsOn) : "Not scheduled" }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: cx(Overview_default.pill, t.renewsIn == null ? Overview_default.neutral : t.renewsIn < 0 ? Overview_default.danger : t.renewsIn <= 30 ? Overview_default.warning : Overview_default.success), children: t.renewsIn == null ? "No current term" : t.renewsIn < 0 ? `${fmt.days(-t.renewsIn)} overdue` : t.renewsIn === 0 ? "Renews today" : `${fmt.days(t.renewsIn)} remaining` })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.subscriptionFacts, children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Fact, { label: "Term", value: c.subscription ? `${c.subscription.termMonths} months` : "Not set" }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Fact, { label: "Status", value: c.subscription ? sentence(c.subscription.status) : "No subscription" })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.capacity, children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.capacityLabel, children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: "Student licence usage" }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { className: t.licensed > 0 && t.students > t.licensed ? Overview_default.dangerText : "", children: t.licensed > 0 ? `${Math.round(t.students / t.licensed * 100)}%` : "Not set" })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: cx(Overview_default.progress, t.licensed > 0 && t.students >= t.licensed * 0.9 && Overview_default.progressWarn), role: "meter", "aria-label": "Student licences used", "aria-valuemin": 0, "aria-valuemax": Math.max(t.licensed, t.students, 1), "aria-valuenow": t.students, "aria-valuetext": `${fmt.int(t.students)} enrolled students; ${fmt.int(t.licensed)} licensed seats`, children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { style: { width: `${t.licensed ? Math.min(t.students / t.licensed * 100, 100) : 0}%` } }) }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("p", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: fmt.int(t.students) }),
            " students ",
            /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("span", { children: [
              "of ",
              t.licensed ? fmt.int(t.licensed) : "no configured",
              " licensed seats"
            ] })
          ] }),
          t.licensed > 0 && t.students > t.licensed && /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("span", { className: Overview_default.dangerText, children: [
            fmt.plural(t.students - t.licensed, "student"),
            " over capacity"
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("button", { type: "button", className: Overview_default.fullButton, onClick: () => onNavigate("subscription"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "file", size: 15 }),
          "View subscription details"
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("section", { className: Overview_default.moduleSection, "aria-labelledby": "modules-heading", children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.sectionHeading, children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("h3", { id: "modules-heading", children: [
            "Modules & adoption ",
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.count, children: d.modules.length })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("p", { children: "Subscription status and the work happening across this campus." })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("button", { type: "button", className: Overview_default.outlineButton, onClick: () => onNavigate("modules"), children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "arrange", size: 15 }),
          "Manage modules",
          c.requests.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.requestCount, children: c.requests.length })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.moduleToolbar, children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.filters, role: "group", "aria-label": "Filter modules", children: [{ key: "all", label: "All modules", count: d.modules.length }, { key: "subscribed", label: "Subscribed", count: subscribed.length }, { key: "attention", label: "Needs review", count: review.length }].map((f) => /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("button", { type: "button", "aria-pressed": filter === f.key, onClick: () => setFilter(f.key), children: [
          f.label,
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: f.count })
        ] }, f.key)) }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.moduleSearch, children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "search", size: 16 }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("label", { htmlFor: searchId, className: "sr-only", children: "Search modules" }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("input", { id: searchId, placeholder: "Find a module\u2026", value: search, onChange: (e) => setSearch(e.target.value) }),
          search && /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", "aria-label": "Clear module search", onClick: () => setSearch(""), children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "x", size: 14 }) })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.moduleGrid, children: visible.map((m) => /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(ModuleCard, { m, college: c, onManage: () => onNavigate("modules"), onRetry: refresh }, m.key)) }),
      visible.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: cx(Overview_default.card, Overview_default.noModules), children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: filter === "attention" && !search ? "circleCheck" : "search", size: 26 }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("h4", { children: filter === "attention" && !search ? "No modules need review" : "No matching modules" }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("p", { children: filter === "attention" && !search ? "No reporting failures, ended trials or inactive reporting modules." : "Try a different name or reset your filters." }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", className: Overview_default.textButton, onClick: () => {
          setSearch("");
          setFilter("all");
        }, children: "Show all modules" })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.bottomGrid, children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("section", { className: cx(Overview_default.card, Overview_default.activity), "aria-labelledby": "activity-heading", children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(CardHeading, { id: "activity-heading", icon: "history", title: "Recent activity", subtitle: "The latest changes across this college", action: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", className: Overview_default.textButton, onClick: () => onNavigate("activity"), children: "View full log" }) }),
        d.recent.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.emptyState, children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "history", size: 26 }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("h4", { children: "No activity recorded yet" }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("p", { children: "College and platform changes will appear here." })
        ] }) : /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("ol", { className: Overview_default.timeline, children: d.recent.map((r) => /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("li", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: cx(Overview_default.timelineIcon, r.kalvi && Overview_default.teamIcon), children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: r.kalvi ? "building" : "person", size: 16 }) }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.timelineContent, children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("p", { children: r.summary }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("span", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: r.who }),
              r.kalvi && /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.teamLabel, children: "Kalvi team" })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("time", { dateTime: r.at, title: fmt.dayTime(r.at), children: [
            fmt.ago(r.at, now),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: fmt.day(r.at) })
          ] })
        ] }, r.id)) }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.activityFooter, children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "clock", size: 14 }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("span", { children: [
            "Last workspace activity: ",
            d.lastUsed ? fmt.dayTime(d.lastUsed) : "No activity yet"
          ] })
        ] })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.contextStack, children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("section", { className: cx(Overview_default.card, Overview_default.setup), "aria-labelledby": "setup-heading", children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(CardHeading, { id: "setup-heading", icon: "circleCheck", title: "Campus readiness", action: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", className: Overview_default.textButton, onClick: () => onNavigate("setup"), children: "View checklist" }) }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.setupSummary, children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("strong", { children: [
              setupPct,
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: "%" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("b", { children: [
                setupDone,
                " of ",
                setupTotal,
                " setup steps complete"
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: setupTotal && setupDone === setupTotal ? "Core setup is complete" : "Completed by the College Admin" })
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.setupSegments, role: "meter", "aria-label": "Core setup completion", "aria-valuemin": 0, "aria-valuemax": setupTotal || 1, "aria-valuenow": setupDone, children: c.setupSteps.map((st) => /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: st.done ? Overview_default.segmentDone : "", title: `${st.title}: ${st.done ? "complete" : "incomplete"}` }, st.key)) }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.setupNext, children: nextSetup ? /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)(import_jsx_runtime27.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.label, children: "NEXT SETUP STEP" }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: nextSetup.title })
          ] }) : setupTotal ? /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)(import_jsx_runtime27.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "check", size: 16 }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: "All core setup steps are complete." })
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: "No setup checklist is available." }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("section", { className: cx(Overview_default.card, Overview_default.contacts), "aria-labelledby": "contacts-heading", children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(CardHeading, { id: "contacts-heading", icon: "person", title: "College contacts", action: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", className: Overview_default.textButton, onClick: () => onNavigate("admin"), children: "Manage" }) }),
          d.admin ? /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)(import_jsx_runtime27.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.adminIdentity, children: [
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.avatar, children: fmt.initials(d.admin.name) }),
              /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { children: [
                /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("strong", { children: d.admin.name }),
                /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: "College Admin" })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: cx(Overview_default.pill, d.admin.status === "ACTIVE" ? Overview_default.success : ["DISABLED", "SUSPENDED"].includes(d.admin.status) ? Overview_default.danger : Overview_default.warning), children: ACCOUNT[d.admin.status] ?? sentence(d.admin.status) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.contactEmail, children: [
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "mail", size: 15 }),
              /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: d.admin.email })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Fact, { label: "Last sign-in", value: d.admin.lastSignIn ? fmt.dayTime(d.admin.lastSignIn) : "Never signed in" })
          ] }) : /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("p", { className: Overview_default.contactEmpty, children: "No College Admin assigned. Review admin access to complete the handover." }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.accountOwner, children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: "Kalvi account owner" }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: c.accountOwner || "Not assigned" })
          ] })
        ] })
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("footer", { className: Overview_default.overviewFooter, children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "info", size: 14 }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: "Module trends cover the last 30 days. Sign-in trends count unique people per day." }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: "Times in IST" })
    ] })
  ] });
}
function ModuleCard({ m, college, onManage, onRetry }) {
  const config = MODULES[m.key] ?? { color: "#63758c", description: "Campus operations & activity" };
  const insights = m.insights;
  const historical = m.status === "off" && !!insights && (insights.stats.some((st) => (st.value ?? 0) > 0) || insights.activity.points.some((n) => n > 0));
  const showMetrics = !!insights && (m.status !== "off" || historical);
  const points = insights?.activity.points ?? [];
  const total = points.reduce((sum, n) => sum + n, 0);
  const setup = college.setupModules.find((sm) => sm.key === m.key);
  const top = insights?.top;
  const topMax = Math.max(...top?.rows.map((r) => r.value) ?? [], 1);
  return /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("article", { className: cx(Overview_default.card, Overview_default.moduleCard, m.status === "off" && !historical && Overview_default.moduleOff), style: { "--module-color": config.color }, children: [
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.moduleCardHeader, children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.moduleIcon, children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { d: m.icon, size: 21 }) }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("h4", { children: m.name }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("p", { children: config.description })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(StatusPill, { m })
    ] }),
    m.trialEndsOn && ["trial", "trialEnded"].includes(m.status) && /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: cx(Overview_default.trialNote, m.status === "trialEnded" && Overview_default.dangerText), children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "clock", size: 13 }),
      m.status === "trialEnded" ? "Trial ended" : "Trial ends",
      " ",
      fmt.date(m.trialEndsOn)
    ] }),
    m.failed ? /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.moduleUnavailable, children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "warn", size: 22 }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: "Metrics couldn\u2019t be loaded" }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: "Subscription status is still available." }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", className: Overview_default.textButton, onClick: onRetry, children: "Retry metrics" })
    ] }) : showMetrics && insights ? /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)(import_jsx_runtime27.Fragment, { children: [
      historical && /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.historical, children: "Historical data \xB7 currently not subscribed" }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("dl", { className: Overview_default.moduleMetrics, children: insights.stats.map((st) => /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("dt", { children: st.label }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("dd", { children: st.value == null ? "\u2014" : `${fmt.int(st.value)}${st.format === "pct" ? "%" : ""}` })
      ] }, st.label)) }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.moduleTrend, children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.label, children: "LAST 30 DAYS" }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("b", { children: [
            fmt.int(total),
            " ",
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: insights.activity.unit[total === 1 ? 0 : 1] })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Sparkline, { values: points, width: 120, height: 35, color: config.color, label: `${m.name}: ${insights.activity.label} over the last 30 days` })
      ] }),
      top && top.rows.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("details", { className: Overview_default.topDetails, children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("summary", { children: [
          top.title,
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("span", { children: [
            top.rows.length,
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: "chevDown", size: 13 })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("ol", { children: top.rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("li", { children: [
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { title: row.name, children: row.name }),
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: row.sub })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("strong", { children: [
            fmt.int(row.value),
            " ",
            /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: top.unit[row.value === 1 ? 0 : 1] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.topBar, style: { width: `${row.value / topMax * 100}%` } })
        ] }, row.id)) })
      ] })
    ] }) : /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.moduleUnavailable, children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: m.status === "off" ? "layers" : "chart", size: 24 }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: m.status === "off" ? "Not part of this subscription" : "Usage reporting not available yet" }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: m.status === "off" ? "Review this module in the college\u2019s subscription." : "This module does not currently provide usage metrics." })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.moduleFooter, children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: setup ? `${setup.checks.filter((ch) => ch.ok).length}/${setup.checks.length} setup checks complete` : m.status === "off" ? "Available in the module catalogue" : "College module" }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", onClick: onManage, children: m.status === "off" ? "Review module" : "Manage" })
    ] })
  ] });
}
function StatusPill({ m }) {
  return /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: cx(Overview_default.pill, m.status === "active" ? Overview_default.success : m.status === "trial" ? Overview_default.warning : m.status === "trialEnded" ? Overview_default.danger : Overview_default.neutral), children: m.status === "active" ? "Active" : m.status === "trial" ? "On trial" : m.status === "trialEnded" ? "Trial ended" : "Not subscribed" });
}
function Metric({ icon, label, value, note, accent, onClick, title }) {
  const content = /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)(import_jsx_runtime27.Fragment, { children: [
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.metricTop, children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: label }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: icon, size: 18 })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("strong", { className: Overview_default.metricValue, title, children: value }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { className: Overview_default.metricNote, children: note })
  ] });
  return onClick ? /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("button", { type: "button", className: cx(Overview_default.card, Overview_default.metric, accent && Overview_default.metricAccent, Overview_default.metricClickable), onClick, children: content }) : /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: cx(Overview_default.card, Overview_default.metric, accent && Overview_default.metricAccent), children: content });
}
function CardHeading({ id, icon, title, subtitle, action }) {
  return /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.cardHeading, children: [
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("h3", { id, children: [
        /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(Icon, { name: icon, size: 17 }),
        title
      ] }),
      subtitle && /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("p", { children: subtitle })
    ] }),
    action
  ] });
}
function Fact({ label, value }) {
  return /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.fact, children: [
    /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("span", { children: label }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("b", { children: value })
  ] });
}
function sentence(value) {
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase().replaceAll("_", " ");
}
function OverviewSkeleton() {
  return /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.overview, role: "status", "aria-label": "Loading college overview", children: [
    /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.metrics, children: [0, 1, 2, 3].map((n) => /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: cx(Overview_default.card, Overview_default.metric), children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(SkeletonLines, { rows: 3 }) }, n)) }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsxs)("div", { className: Overview_default.analyticsGrid, children: [
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.card, style: { padding: 24, minHeight: 350 }, children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(SkeletonLines, { rows: 7 }) }),
      /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.card, style: { padding: 24 }, children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(SkeletonLines, { rows: 7 }) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.moduleGrid, children: [0, 1, 2].map((n) => /* @__PURE__ */ (0, import_jsx_runtime27.jsx)("div", { className: Overview_default.card, style: { padding: 24 }, children: /* @__PURE__ */ (0, import_jsx_runtime27.jsx)(SkeletonLines, { rows: 5 }) }, n)) })
  ] });
}

// tmp/render-college-overview.tsx
function render(college, overview) {
  const client = new import_react_query4.QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false, gcTime: Infinity } } });
  client.setQueryData(["platform", "college", college.id, "overview"], overview);
  const markup = (0, import_server.renderToStaticMarkup)((0, import_react23.createElement)(import_react_query4.QueryClientProvider, { client }, (0, import_react23.createElement)(OverviewTab, { college, onNavigate: () => {
  } })));
  client.clear();
  return markup;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  render
});
