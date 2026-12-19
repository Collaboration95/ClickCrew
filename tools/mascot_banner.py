"""Generate the README mascot banner: a one-eyed yellow computer with a camera on its head
clicks through a tiny kettle shop, types SAVE10, finds the bug, then says a quip.
Same sticker style as Jibnip (physical-ai-hack/tools/mascot_banner.py).

usage: python3 tools/mascot_banner.py assets/mascot.svg            -> animated banner
       python3 tools/mascot_banner.py OUT.svg <t 0..1>              -> static frame at time t (for checking)
"""
import sys

W, H = 768, 200
STATIC_T = float(sys.argv[2]) if len(sys.argv) > 2 else None
CYCLE_S = 10
DUR = f"{CYCLE_S}s"

INK = "#0d1b2a"   # site --ink
YEL, YEL_D, YEL_L = "#6f9bf5", "#1f5bd8", "#dbeaff"   # body: site --blue family
SERVO, SERVO_D = "#132437", "#09131f"   # screen: site --sandbox
BASE, BASE_D = "#465e71", "#2c4052"   # site --quiet
TEAL, TEAL_D, TEAL_L = "#2ec4b6", "#087466", "#75fff1"   # site --teal / --pass
RED, RED_D = "#bc123a", "#8a0c2a"   # site --bug
FONT = "ui-rounded, 'SF Pro Rounded', 'Nunito', system-ui, sans-serif"
MONO = "ui-monospace, 'SF Mono', Menlo, monospace"

# Mascot (one-eyed computer) and the shop page it tests
MX, EYE_Y = 352, 119
GROUND = 182

# Cursor tip waypoints
REST = (410, 150)
ADD = (584, 91)
FIELD = (482, 127)
APPLY = (560, 127)
VALUE = (588, 160)

# Timeline (fraction of one cycle)
T_ADD, T_FIELD, T_APPLY = 0.19, 0.33, 0.52
T_TYPE0, T_TYPE1 = 0.35, 0.45
T_DISC = 0.55          # discount line shows "-$10.00"
T_BUG = 0.58           # bug crawls out
TALK_FROM, TALK_TO = 0.63, 0.975
T_RESET = 0.985
BEGIN = f"-{TALK_FROM * CYCLE_S + 0.2:.2f}s"   # open mid-cycle so a quip is on screen at load

QUIPS = [
    ["SAVE10 took $10 off.", "The PR says 10%."],
    ["Clicking every button", "so you don't have to."],
    ["Works on my machine.", "I get my own machine."],
    ["I don't read the code.", "I read the screen."],
    ["Bug found. Recorded.", "Jump to the bad part."],
    ["Three testers passed.", "I'm the picky one."],
]

CURSOR = [
    (0.00, REST), (0.08, REST), (0.17, ADD), (0.21, ADD), (0.30, FIELD), (0.47, FIELD),
    (0.51, APPLY), (0.54, APPLY), (0.57, VALUE), (0.64, VALUE), (0.74, REST), (1.00, REST),
]
PUPIL = [
    (0.00, (0, 0)), (0.08, (0, 0)), (0.17, (6, -3)), (0.24, (6, -3)), (0.30, (4, 1)), (0.47, (4, 1)),
    (0.51, (6, 1)), (0.56, (6, 2)), (0.60, (7, 3)), (0.66, (7, 3)), (0.70, (-5, -2)), (0.96, (-5, -2)), (1.00, (0, 0)),
]


def fmt(v):
    return " ".join(f"{x:.2f}" for x in v) if isinstance(v, tuple) else f"{v:.3f}"


def at(pts, t):
    for (t0, v0), (t1, v1) in zip(pts, pts[1:]):
        if t0 <= t <= t1:
            a = 0 if t1 == t0 else (t - t0) / (t1 - t0)
            a = a * a * (3 - 2 * a)
            if isinstance(v0, tuple):
                return tuple(p + (q - p) * a for p, q in zip(v0, v1))
            return v0 + (v1 - v0) * a
    return pts[-1][1]


def move(pts):
    """Smooth translate along waypoints. Returns (attr, child)."""
    if STATIC_T is not None:
        return f' transform="translate({fmt(at(pts, STATIC_T))})"', ""
    kt = ";".join(f"{t:.3f}" for t, _ in pts)
    vals = ";".join(fmt(v) for _, v in pts)
    spl = ";".join(["0.45 0 0.55 1"] * (len(pts) - 1))
    return "", (f'<animateTransform attributeName="transform" type="translate" values="{vals}" keyTimes="{kt}" '
                f'calcMode="spline" keySplines="{spl}" dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"/>')


def vis(on_ranges):
    """opacity 1 inside any [a,b) range, else 0."""
    if STATIC_T is not None:
        return f' opacity="{1 if any(a <= STATIC_T < b for a, b in on_ranges) else 0}"', ""
    pts = sorted({0.0, 1.0, *[min(x, 1.0) for r in on_ranges for x in r]})
    vals = ["1" if any(a <= p < b for a, b in on_ranges) else "0" for p in pts]
    return "", (f'<animate attributeName="opacity" values="{";".join(vals)}" keyTimes="{";".join(f"{p:.3f}" for p in pts)}" '
                f'calcMode="discrete" dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"/>')


def pop(t_in, t_out, cx, cy):
    """Scale-in sticker pop around (cx, cy), visible t_in..t_out."""
    if STATIC_T is not None:
        s = 1 if t_in <= STATIC_T < t_out else 0
        return f' transform="translate({cx} {cy}) scale({s}) translate({-cx} {-cy})"', ""
    kt = [0, t_in, t_in + 0.015, t_in + 0.03, t_out, min(t_out + 0.001, 1), 1]
    vals = [0, 0, 1.25, 1, 1, 0, 0]
    tv = ";".join(f"{cx - cx * v:.2f} {cy - cy * v:.2f}" for v in vals)
    return "", (f'<animateTransform attributeName="transform" type="translate" values="{tv}" keyTimes="{";".join(f"{k:.3f}" for k in kt)}" '
                f'dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"/>'
                f'<animateTransform attributeName="transform" type="scale" additive="sum" values="{";".join(map(str, vals))}" '
                f'keyTimes="{";".join(f"{k:.3f}" for k in kt)}" dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"/>')


def click_ring(t, x, y):
    if STATIC_T is not None:
        on = t <= STATIC_T < t + 0.04
        return f'<circle cx="{x}" cy="{y}" r="11" fill="none" stroke="{TEAL}" stroke-width="3" opacity="{0.8 if on else 0}"/>'
    kt = f"0;{t - 0.002:.3f};{t:.3f};{t + 0.04:.3f};1"
    return (f'<circle cx="{x}" cy="{y}" r="2" fill="none" stroke="{TEAL}" stroke-width="3" opacity="0">'
            f'<animate attributeName="r" values="2;2;2;16;16" keyTimes="{kt}" dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"/>'
            f'<animate attributeName="opacity" values="0;0;.9;0;0" keyTimes="{kt}" dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"/>'
            f'</circle>')


def typed():
    """SAVE10 revealed letter by letter through a clip rect."""
    full = 66
    if STATIC_T is not None:
        w = 0 if STATIC_T < T_TYPE0 else full if STATIC_T >= T_TYPE1 else full * (STATIC_T - T_TYPE0) / (T_TYPE1 - T_TYPE0)
        if STATIC_T >= T_RESET:
            w = 0
        return f'<rect x="456" y="114" width="{w:.1f}" height="24"/>'
    steps = 6
    kt, vals = [0.0], [0]
    for k in range(steps + 1):
        kt.append(T_TYPE0 + (T_TYPE1 - T_TYPE0) * k / steps)
        vals.append(full * k / steps)
    kt += [T_RESET, 1.0]
    vals += [full, 0]
    return (f'<rect x="456" y="114" width="0" height="24"><animate attributeName="width" values="{";".join(f"{v:.1f}" for v in vals)}" '
            f'keyTimes="{";".join(f"{k:.3f}" for k in kt)}" calcMode="discrete" dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"/></rect>')


def bubbles():
    """Speech bubble left of the mascot, tail at its screen. One quip per cycle."""
    n, total = len(QUIPS), f"{CYCLE_S * len(QUIPS)}s"
    out = []
    for i, lines in enumerate(QUIPS):
        h = 22 + 22 * len(lines)
        y0 = 104 - h
        txt = "".join(f'<text x="158" y="{y0 + 30 + 22 * k}" text-anchor="middle">{line}</text>'
                      for k, line in enumerate(lines))
        if STATIC_T is not None:
            op = ' opacity="1"' if (i == 0 and TALK_FROM <= STATIC_T < TALK_TO) else ' opacity="0"'
            anim = ""
        else:
            a, b = (i + TALK_FROM) / n, (i + TALK_TO) / n
            f = 0.15 / (CYCLE_S * n)
            kt = [0, a, a + f, b - f, b, 1]
            op = ' opacity="0"'
            anim = (f'<animate attributeName="opacity" values="0;0;1;1;0;0" '
                    f'keyTimes="{";".join(f"{k:.5f}" for k in kt)}" dur="{total}" begin="{BEGIN}" repeatCount="indefinite"/>')
        out.append(f'''<g{op}>{anim}
      <path d="M56 {y0} H260 Q276 {y0} 276 {y0 + 16} V88 Q276 104 260 104 H258 L302 118 L236 104 H56 Q40 104 40 88 V{y0 + 16} Q40 {y0} 56 {y0} Z" fill="#ffffff" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/>
      <g font-family="{FONT}" font-weight="700" font-size="16" fill="{INK}">{txt}</g>
    </g>''')
    return "\n    ".join(out)


def loop(attr, values, dur):
    """Free-running ambient animation (ignored in static mode)."""
    if STATIC_T is not None:
        return ""
    return f'<animate attributeName="{attr}" values="{values}" dur="{dur}" repeatCount="indefinite"/>'


cur_tr, cur_anim = move(CURSOR)
pup_tr, pup_anim = move(PUPIL)
badge_tr, badge_anim = pop(T_ADD + 0.01, T_RESET, 606, 31)
disc_tr, disc_anim = vis([(T_DISC, T_RESET)])
dash_tr, dash_anim = vis([(0.0, T_DISC), (T_RESET, 1.01)])
ring_tr, ring_anim = vis([(T_BUG, T_RESET)])
bug_tr, bug_anim = pop(T_BUG, T_RESET, 634, 142)

if STATIC_T is None:
    blink = (f'<animateTransform attributeName="transform" type="scale" values="1 0;1 0;1 1;1 0;1 0;1 1;1 0;1 0" '
             f'keyTimes="0;0.10;0.11;0.12;0.88;0.89;0.90;1" dur="{DUR}" begin="{BEGIN}" repeatCount="indefinite"/>')
    bob = '<animateTransform attributeName="transform" type="translate" values="0 0;0 -3;0 0" dur="1.6s" repeatCount="indefinite"/>'
    wiggle = '<animateTransform attributeName="transform" type="rotate" values="-8;8;-8" dur="0.5s" repeatCount="indefinite"/>'
    blink_tr = ""
else:
    blink = bob = wiggle = ""
    blink_tr = ' transform="scale(1 0)"'

KETTLE = (f'<g transform="translate(475 80)" fill="#ffffff" stroke="{INK}" stroke-width="2" stroke-linejoin="round">'
          
          f'<path d="M-11 -2 q-9 0 -6 9" fill="none" stroke-linecap="round"/>'
          f'<path d="M10 -2 l9 -8 v4 l-7 9 z"/>'
          f'<path d="M-12 12 L-10 -6 Q0 -12 10 -6 L12 12 Z"/>'
          f'<circle cx="0" cy="-11" r="2.5"/></g>')

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-label="A one-eyed yellow computer with a camera on its head clicks through a tiny kettle shop, types the coupon SAVE10, sees ten dollars come off instead of ten percent, and a bug crawls out. Then it says a quip in a speech bubble; the quip changes every cycle.">
  <title>A tester with its own computer finds the SAVE10 bug</title>
  <defs>
    <linearGradient id="yel" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="{YEL_L}"/><stop offset=".4" stop-color="{YEL}"/><stop offset="1" stop-color="{YEL_D}"/></linearGradient>
    <linearGradient id="teal" x1="0" x2="1" y1="0" y2="1"><stop offset="0" stop-color="{TEAL_L}"/><stop offset=".35" stop-color="{TEAL}"/><stop offset="1" stop-color="{TEAL_D}"/></linearGradient>
    <linearGradient id="slate" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#7e93a6"/><stop offset="1" stop-color="{BASE_D}"/></linearGradient>
    <radialGradient id="eye" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e6ecf5"/></radialGradient>
    <clipPath id="typed">{typed()}</clipPath>
    <filter id="halo" x="-10%" y="-10%" width="120%" height="120%">
      <feMorphology in="SourceAlpha" operator="dilate" radius="2.2" result="d"/>
      <feFlood flood-color="#ffffff" flood-opacity=".9"/>
      <feComposite in2="d" operator="in" result="o"/>
      <feMerge><feMergeNode in="o"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>

  <g filter="url(#halo)">
    <!-- speech bubbles: one quip per cycle -->
    {bubbles()}

    <!-- the shop page under test -->
    <ellipse cx="528" cy="{GROUND - 2}" rx="96" ry="4" fill="{INK}" opacity=".12"/>
    <g>
      <rect x="440" y="26" width="176" height="150" rx="12" fill="#ffffff" stroke="{INK}" stroke-width="2.5"/>
      <path d="M441.3 46 V38 Q441.3 27.3 452 27.3 H604 Q614.7 27.3 614.7 38 V46 Z" fill="#eef5f7"/>
      <path d="M441 46 H615" stroke="{INK}" stroke-width="2"/>
      <circle cx="453" cy="36.5" r="3" fill="{RED}"/><circle cx="463" cy="36.5" r="3" fill="{YEL}"/><circle cx="473" cy="36.5" r="3" fill="{TEAL}"/>
      <path d="M592 32 h3 l3 9 h9 l2 -6 h-12" fill="none" stroke="{INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <g{badge_tr}>{badge_anim}
        <circle cx="607" cy="31" r="6.5" fill="{TEAL}" stroke="{INK}" stroke-width="2"/>
        <text x="607" y="34.6" text-anchor="middle" font-family="{FONT}" font-weight="800" font-size="10" fill="{INK}">1</text>
      </g>

      <rect x="452" y="56" width="46" height="46" rx="9" fill="url(#teal)" stroke="{INK}" stroke-width="2"/>
      {KETTLE}
      <rect x="508" y="59" width="80" height="7" rx="3.5" fill="{INK}" opacity=".85"/>
      <rect x="508" y="72" width="54" height="5" rx="2.5" fill="#bed2dc"/>
      <rect x="508" y="85" width="28" height="7" rx="3.5" fill="{BASE}"/>
      <rect x="562" y="82" width="44" height="19" rx="9.5" fill="url(#yel)" stroke="{INK}" stroke-width="2"/>
      <text x="584" y="95.5" text-anchor="middle" font-family="{FONT}" font-weight="800" font-size="10.5" fill="{INK}">Add</text>

      <path d="M452 109 H604" stroke="#bed2dc" stroke-width="2" stroke-dasharray="4 4"/>
      <rect x="452" y="116" width="78" height="22" rx="6" fill="#ffffff" stroke="{INK}" stroke-width="2"/>
      <text x="459" y="131.5" font-family="{MONO}" font-weight="700" font-size="11.5" fill="{INK}" clip-path="url(#typed)">SAVE10</text>
      <rect x="536" y="116" width="50" height="22" rx="11" fill="{SERVO}" stroke="{INK}" stroke-width="2"/>
      <text x="561" y="131" text-anchor="middle" font-family="{FONT}" font-weight="800" font-size="10.5" fill="#ffffff">Apply</text>

      <text x="452" y="163" font-family="{FONT}" font-weight="700" font-size="11" fill="{BASE}">Discount</text>
      <g{dash_tr}>{dash_anim}<rect x="580" y="155" width="22" height="5" rx="2.5" fill="#bed2dc"/></g>
      <g{disc_tr}>{disc_anim}<text x="603" y="163" text-anchor="end" font-family="{MONO}" font-weight="800" font-size="12" fill="{RED_D}">-$10.00</text></g>
      <g{ring_tr}>{ring_anim}<rect x="544" y="148" width="66" height="22" rx="11" fill="none" stroke="{RED}" stroke-width="2.5" stroke-dasharray="5 4"/></g>
    </g>

    <!-- the bug -->
    <g{bug_tr}>{bug_anim}
      <g transform="translate(634 142)"><g>{wiggle}
        <path d="M-7 -4 l-6 -3 M-8 2 l-7 0 M-7 7 l-6 4 M7 -4 l6 -3 M8 2 l7 0 M7 7 l6 4" stroke="{INK}" stroke-width="2" stroke-linecap="round"/>
        <path d="M-3 -12 q-3 -6 -7 -6 M3 -12 q3 -6 7 -6" stroke="{INK}" stroke-width="2" fill="none" stroke-linecap="round"/>
        <circle cx="0" cy="-9" r="5" fill="{SERVO}" stroke="{INK}" stroke-width="2"/>
        <ellipse cx="0" cy="3" rx="9.5" ry="10" fill="{RED}" stroke="{INK}" stroke-width="2.5"/>
        <path d="M0 -6 V13" stroke="{INK}" stroke-width="2"/>
        <circle cx="-4.5" cy="1" r="2" fill="{INK}"/><circle cx="4.5" cy="6" r="2" fill="{INK}"/><circle cx="-4" cy="8" r="1.6" fill="{INK}"/>
        <path d="M-6 -2 q2 -3 4 -3" stroke="#ff9b9b" stroke-width="2" fill="none" stroke-linecap="round"/>
      </g></g>
    </g>

    <!-- the mascot: a one-eyed computer with a camera on its head -->
    <ellipse cx="{MX}" cy="{GROUND - 1}" rx="52" ry="5" fill="{INK}" opacity=".18"/>
    <g>{bob}
      <rect x="{MX - 34}" y="160" width="16" height="18" rx="5" fill="{SERVO}" stroke="{INK}" stroke-width="2.5"/>
      <rect x="{MX + 18}" y="160" width="16" height="18" rx="5" fill="{SERVO}" stroke="{INK}" stroke-width="2.5"/>
      <!-- camera on its head -->
      <rect x="{MX - 16}" y="72" width="32" height="16" rx="5" fill="{SERVO}" stroke="{INK}" stroke-width="2.5"/>
      <circle cx="{MX + 6}" cy="80" r="4.5" fill="url(#teal)" stroke="{INK}" stroke-width="1.5"/>
      <circle cx="{MX - 7}" cy="80" r="3" fill="{RED}">{loop("opacity", "1;1;.15;1", "1.2s")}</circle>
      <!-- body -->
      <rect x="{MX - 46}" y="84" width="92" height="80" rx="18" fill="url(#yel)" stroke="{INK}" stroke-width="2.5"/>
      <path d="M{MX - 36} 98 q0 -8 9 -9" stroke="{YEL_L}" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M{MX - 20} 154 H{MX + 14}" stroke="{YEL_D}" stroke-width="3" stroke-linecap="round"/>
      <circle cx="{MX + 30}" cy="154" r="3.2" fill="{TEAL}" stroke="{INK}" stroke-width="1.5"/>
      <!-- screen is the eye -->
      <rect x="{MX - 34}" y="94" width="68" height="50" rx="12" fill="{SERVO}" stroke="{INK}" stroke-width="2.5"/>
      <g transform="translate({MX} {EYE_Y})">
        <circle r="18" fill="url(#eye)" stroke="{INK}" stroke-width="1.5"/>
        <g{pup_tr}>{pup_anim}
          <circle r="8.5" fill="{INK}"/><circle cx="3" cy="-3.2" r="2.6" fill="#fff"/>
        </g>
        <g{blink_tr}>{blink}
          <circle r="18.5" fill="{SERVO}"/>
          <path d="M-15 0 q15 6 30 0" stroke="#465e71" stroke-width="2" fill="none" stroke-linecap="round"/>
        </g>
      </g>
    </g>

    <!-- click ripples + the cursor it drives -->
    {click_ring(T_ADD, *ADD)}
    {click_ring(T_FIELD, *FIELD)}
    {click_ring(T_APPLY, *APPLY)}
    <g{cur_tr}>{cur_anim}
      <path d="M0 0 V24 L6 18.5 L10.5 28 L15 26 L10.6 16.8 H18 Z" fill="#ffffff" stroke="{INK}" stroke-width="2.5" stroke-linejoin="round"/>
    </g>
  </g>
</svg>
'''
open(sys.argv[1], "w").write(svg)
