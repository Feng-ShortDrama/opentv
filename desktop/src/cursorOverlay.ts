// System-level always-on-top click-through pseudo-3D OpenSkydive cursor overlay.
// Renders across the full OS display (including other apps like Chrome/Feishu)
// using an Electron transparent non-focusable BrowserWindow with 2.5D sculptural
// OpenDesign TV brand geometry, spring-physics banking, click ripples, and target brackets.

import { app, BrowserWindow, screen } from 'electron';
import type { BrowserWindow as ElectronBrowserWindow, BrowserWindowConstructorOptions, Screen } from 'electron';

export type CursorOverlayMode = 'drive' | 'guide' | 'dry-run';

export interface CursorOverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CursorOverlayPayload {
  action: 'move' | 'click' | 'guide' | 'hide';
  /** Coordinate space: 'viewport' maps relative to mainWindow content bounds; 'screen' uses raw OS screen DIPs. */
  space?: 'viewport' | 'screen';
  x?: number;
  y?: number;
  label?: string;
  mode?: CursorOverlayMode;
  rect?: CursorOverlayRect;
  autoHideMs?: number;
}

export interface CursorOverlayElectronApi {
  BrowserWindow: new (options?: BrowserWindowConstructorOptions) => ElectronBrowserWindow;
  screen: Pick<Screen, 'getDisplayNearestPoint' | 'getPrimaryDisplay'>;
}

let overlayWin: ElectronBrowserWindow | null = null;
let overlayReady: Promise<void> | null = null;
let overlayBounds: { x: number; y: number; width: number; height: number } | null = null;
let hideTimer: NodeJS.Timeout | null = null;
let quitHookAttached = false;

function buildCursorOverlayHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
  html, body {
    margin: 0; padding: 0; width: 100%; height: 100%;
    background: transparent; overflow: hidden; pointer-events: none;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif;
  }
  #stage {
    position: fixed; inset: 0; pointer-events: none; overflow: hidden;
  }
  #trailSvg {
    position: fixed; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible;
  }
  .target-box {
    position: fixed; pointer-events: none;
    border-radius: 12px;
    border: 1.5px solid rgba(99, 254, 19, 0.82);
    background: rgba(99, 254, 19, 0.07);
    box-shadow:
      0 0 0 1px rgba(10, 12, 16, 0.45),
      0 0 22px rgba(99, 254, 19, 0.28),
      inset 0 0 14px rgba(99, 254, 19, 0.12);
    opacity: 0;
    transform: scale(0.96);
    transition: opacity 180ms ease, transform 220ms cubic-bezier(0.22, 1, 0.36, 1), left 180ms ease, top 180ms ease, width 180ms ease, height 180ms ease;
  }
  .target-box.is-visible {
    opacity: 1;
    transform: scale(1);
  }
  .target-box.is-guide {
    border-color: rgba(56, 232, 200, 0.9);
    background: rgba(56, 232, 200, 0.08);
    box-shadow:
      0 0 0 1px rgba(10, 12, 16, 0.45),
      0 0 26px rgba(56, 232, 200, 0.32),
      inset 0 0 16px rgba(56, 232, 200, 0.14);
    animation: otvGuidePulse 1.6s ease-in-out infinite;
  }
  @keyframes otvGuidePulse {
    0%, 100% { box-shadow: 0 0 0 1px rgba(10,12,16,0.45), 0 0 18px rgba(56,232,200,0.25); }
    50% { box-shadow: 0 0 0 3px rgba(56,232,200,0.22), 0 0 30px rgba(99,254,19,0.42); }
  }
  .ripple {
    position: fixed; width: 16px; height: 16px; border-radius: 999px;
    margin-left: -8px; margin-top: -8px; pointer-events: none;
    border: 2px solid #63fe13;
    box-shadow: 0 0 16px rgba(99, 254, 19, 0.7), inset 0 0 8px rgba(99, 254, 19, 0.45);
    transform: perspective(180px) rotateX(28deg) scale(0.4);
    opacity: 0.95;
    animation: otvRippleOut 560ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
  .ripple.is-secondary {
    border-width: 1.2px;
    border-color: rgba(30, 230, 184, 0.85);
    animation-duration: 720ms;
    animation-delay: 70ms;
  }
  @keyframes otvRippleOut {
    0% { transform: perspective(180px) rotateX(28deg) scale(0.35); opacity: 0.95; }
    100% { transform: perspective(180px) rotateX(28deg) scale(3.5); opacity: 0; }
  }

  /* 2.5D Sculptural OpenDesign TV Brand Cursor — bright pearl-titanium dual-facet body + obsidian 2.5D bevel + neon-lime Play core (pops on both dark & light screens) */
  #cursorRoot {
    position: fixed; left: 0; top: 0; pointer-events: none;
    will-change: transform, opacity;
    opacity: 0;
    transition: opacity 200ms ease;
  }
  #cursorRoot.is-visible { opacity: 1; }

  .cursor-rig {
    position: relative;
    width: 50px; height: 54px;
    /* Anchor tip at (0, 0) */
    transform-origin: 5px 5px;
    transform-style: preserve-3d;
    will-change: transform;
  }

  /* Soft grounded hover shadow that lifts in flight and tightens on click */
  .cursor-shadow {
    position: absolute; left: 5px; top: 10px; width: 40px; height: 44px;
    opacity: 0.52;
    filter: blur(6px);
    transform: translate(5px, 8px) scale(0.95);
    transition: transform 130ms cubic-bezier(0.22, 1, 0.36, 1), opacity 130ms ease, filter 130ms ease;
  }
  .cursor-rig.is-pressing .cursor-shadow {
    transform: translate(1px, 2px) scale(0.86);
    opacity: 0.72;
    filter: blur(2.5px);
  }

  /* Ambient brand neon-lime underglow for high visibility on dark canvases */
  .cursor-aura {
    position: absolute; left: -10px; top: -8px; width: 56px; height: 56px;
    border-radius: 999px;
    background: radial-gradient(circle, rgba(99, 254, 19, 0.42) 0%, rgba(30, 230, 184, 0.18) 45%, transparent 72%);
    filter: blur(8px);
    animation: otvCoreBreathe 2.2s ease-in-out infinite;
  }
  @keyframes otvCoreBreathe {
    0%, 100% { opacity: 0.68; transform: scale(0.95); }
    50% { opacity: 1; transform: scale(1.1); }
  }

  .cursor-body {
    position: relative;
    width: 50px; height: 54px;
    transition: transform 110ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  .cursor-rig.is-pressing .cursor-body {
    transform: translateY(2.5px) scale(0.89);
  }

  /* Micro frosted-glass action pill trailing smoothly beside the pointer */
  #actionPill {
    position: fixed; left: 0; top: 0; pointer-events: none;
    display: inline-flex; align-items: center; gap: 7px;
    max-width: 260px;
    padding: 6px 12px 6px 9px;
    border-radius: 999px;
    background: linear-gradient(145deg, rgba(22, 26, 33, 0.95), rgba(10, 12, 16, 0.92));
    border: 1px solid rgba(99, 254, 19, 0.58);
    box-shadow:
      0 12px 28px rgba(0, 0, 0, 0.52),
      0 0 18px rgba(99, 254, 19, 0.2),
      inset 0 1px 0 rgba(255, 255, 255, 0.2);
    color: #ffffff;
    font-size: 12px; font-weight: 600; letter-spacing: -0.01em;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    opacity: 0;
    will-change: transform, opacity;
    transition: opacity 180ms ease;
  }
  #actionPill.is-visible { opacity: 1; }
  #actionPill.is-guide { border-color: rgba(56, 232, 200, 0.55); }
  .pill-dot {
    width: 7px; height: 7px; border-radius: 999px; flex-shrink: 0;
    background: radial-gradient(circle at 35% 30%, #d4ff9c 0%, #63fe13 55%, #1ea830 100%);
    box-shadow: 0 0 8px rgba(99, 254, 19, 0.85);
  }
  #actionPill.is-guide .pill-dot {
    background: radial-gradient(circle at 35% 30%, #b8fff0 0%, #38e8c8 60%, #0f8a78 100%);
    box-shadow: 0 0 8px rgba(56, 232, 200, 0.85);
  }
</style>
</head>
<body>
  <div id="stage">
    <svg id="trailSvg" viewBox="0 0 1 1" preserveAspectRatio="none">
      <defs>
        <linearGradient id="trailGrad" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#63fe13" stop-opacity="0" />
          <stop offset="55%" stop-color="#1ee6b8" stop-opacity="0.34" />
          <stop offset="100%" stop-color="#63fe13" stop-opacity="0.72" />
        </linearGradient>
      </defs>
      <path id="trailPath" d="" fill="none" stroke="url(#trailGrad)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
    <div id="targetBox" class="target-box"></div>
    <div id="cursorRoot">
      <div id="cursorRig" class="cursor-rig">
        <div class="cursor-aura"></div>
        <!-- Grounded silhouette shadow -->
        <svg class="cursor-shadow" viewBox="0 0 44 48" fill="none">
          <path d="M5 4.2 L35.2 21.8 C37.2 23 36.7 26 34.4 26.5 L22.2 29.1 L15.5 40.4 C14.3 42.4 11.2 41.8 10.9 39.4 L4.2 6.8 C3.9 5.1 4.1 3.7 5 4.2 Z" fill="#000000" />
        </svg>
        <!-- Sculptural 2.5D Pearl-Titanium + Anodized Obsidian Bevel + Electric Lime OpenDesign TV Dart -->
        <svg class="cursor-body" viewBox="0 0 44 48" fill="none" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <!-- Deep machined 2.5D extrusion wall with lime bounce-light -->
            <linearGradient id="extrudeWall" x1="5" y1="6" x2="36" y2="42" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#222a36" />
              <stop offset="50%" stop-color="#0d1118" />
              <stop offset="100%" stop-color="#275e18" />
            </linearGradient>
            <!-- Left lit pearl-ceramic metallic facet (bright pop on dark backgrounds) -->
            <linearGradient id="facetLeft" x1="4" y1="3" x2="19" y2="39" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#ffffff" />
              <stop offset="48%" stop-color="#e5edf5" />
              <stop offset="100%" stop-color="#b9c6d6" />
            </linearGradient>
            <!-- Right shaded brushed-titanium facet (crisp 3D contrast against left facet) -->
            <linearGradient id="facetRight" x1="7" y1="5" x2="36" y2="27" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#dce4ee" />
              <stop offset="52%" stop-color="#adb9c9" />
              <stop offset="100%" stop-color="#8492a6" />
            </linearGradient>
            <!-- OpenDesign TV signature neon-lime play-core jewel -->
            <linearGradient id="limeCore" x1="11" y1="13" x2="24" y2="27" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#dcff9e" />
              <stop offset="45%" stop-color="#63fe13" />
              <stop offset="100%" stop-color="#12d682" />
            </linearGradient>
            <!-- Outer dual-contrast rim (neon-lime energy + dark edge for light screens) -->
            <linearGradient id="rimHighlight" x1="4" y1="3" x2="34" y2="30" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stop-color="#ffffff" stop-opacity="1" />
              <stop offset="55%" stop-color="#c6ff9c" stop-opacity="0.92" />
              <stop offset="100%" stop-color="#63fe13" stop-opacity="0.9" />
            </linearGradient>
            <filter id="coreGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="1.8" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <!-- 2.5D Extruded Base Wall (+2.8px sculptural thickness + neon-lime under-rim) -->
          <path d="M5.8 6.8 L36.4 24.4 C38.5 25.6 38.0 28.8 35.6 29.3 L23.3 31.9 L16.5 43.2 C15.2 45.2 12.0 44.6 11.7 42.1 L4.8 9.2 C4.5 7.4 4.8 6.2 5.8 6.8 Z"
                fill="url(#extrudeWall)" stroke="#63fe13" stroke-opacity="0.72" stroke-width="1.15" stroke-linejoin="round" />

          <!-- Left Lit Pearl-White Facet -->
          <path d="M4.2 3.8 L19.8 25.0 L13.8 39.2 C13.1 40.9 10.6 40.6 10.2 38.7 L3.6 6.2 C3.4 4.9 3.6 4.1 4.2 3.8 Z"
                fill="url(#facetLeft)" />

          <!-- Right Shaded Titanium Facet -->
          <path d="M4.2 3.8 L34.6 21.4 C36.3 22.4 35.9 25.0 33.9 25.5 L19.8 25.0 Z"
                fill="url(#facetRight)" />

          <!-- Crisp Center 3D Spine Ridge -->
          <path d="M4.5 4.2 L19.8 25.0" stroke="#ffffff" stroke-opacity="0.9" stroke-width="1.05" stroke-linecap="round" />

          <!-- Outer Contrast Outline (dark hairline for light UIs + bright specular inner rim) -->
          <path d="M4.2 3.8 L34.6 21.4 C36.3 22.4 35.9 25.0 33.9 25.5 L20.9 27.8 L14.1 39.2 C13.2 40.8 10.6 40.5 10.2 38.7 L3.6 6.2 C3.3 4.8 3.6 4.0 4.2 3.8 Z"
                fill="none" stroke="rgba(10,14,20,0.82)" stroke-width="1.5" stroke-linejoin="round" />
          <path d="M4.6 4.5 L34.1 21.6 C35.5 22.4 35.1 24.4 33.6 24.8 L20.5 27.1 L13.8 38.5 C13.2 39.7 11.2 39.4 10.9 38.1 L4.3 6.5 C4.1 5.4 4.2 4.7 4.6 4.5 Z"
                fill="none" stroke="url(#rimHighlight)" stroke-width="0.95" stroke-linejoin="round" />

          <!-- Deep Obsidian Recessed Pocket + Glowing OpenDesign TV Play-Core Jewel -->
          <path d="M11.6 13.5 L23.0 20.0 C24.0 20.6 23.8 22.1 22.6 22.4 L14.1 24.9 C13.1 25.2 12.2 24.5 12.0 23.5 L10.3 14.9 C10.1 13.8 10.8 13.0 11.6 13.5 Z"
                fill="#0a0e14" stroke="rgba(10,14,20,0.65)" stroke-width="0.9" />
          <path id="brandCore" d="M12.9 15.6 L20.9 20.2 C21.4 20.5 21.3 21.3 20.6 21.5 L14.7 23.2 C14.2 23.4 13.6 23.0 13.5 22.4 L12.3 16.5 C12.2 15.8 12.5 15.4 12.9 15.6 Z"
                fill="url(#limeCore)" filter="url(#coreGlow)" />

          <!-- Crisp Luminous Tip Pinpoint -->
          <circle cx="4.3" cy="4.0" r="1.7" fill="#63fe13" />
          <circle cx="4.3" cy="4.0" r="0.95" fill="#ffffff" />
        </svg>
      </div>
    </div>
    <div id="actionPill"><span class="pill-dot"></span><span id="actionText"></span></div>
  </div>
  <script>
    const stage = document.getElementById('stage');
    const cursorRoot = document.getElementById('cursorRoot');
    const cursorRig = document.getElementById('cursorRig');
    const actionPill = document.getElementById('actionPill');
    const actionText = document.getElementById('actionText');
    const targetBox = document.getElementById('targetBox');
    const trailSvg = document.getElementById('trailSvg');
    const trailPath = document.getElementById('trailPath');

    const syncViewBox = () => {
      trailSvg.setAttribute('viewBox', '0 0 ' + window.innerWidth + ' ' + window.innerHeight);
    };
    syncViewBox();
    window.addEventListener('resize', syncViewBox);

    let visible = false;
    let curX = window.innerWidth * 0.5;
    let curY = window.innerHeight * 0.5;
    let targetX = curX;
    let targetY = curY;
    let vx = 0;
    let vy = 0;
    let pillX = curX + 26;
    let pillY = curY + 26;
    let pressTimer = null;
    let pendingClick = null;
    let rafId = null;
    const trail = [];

    const triggerClickPress = (x, y) => {
      if (pressTimer) clearTimeout(pressTimer);
      cursorRig.classList.add('is-pressing');
      spawnRipple(x, y);
      pressTimer = setTimeout(() => {
        cursorRig.classList.remove('is-pressing');
        pressTimer = null;
      }, 180);
    };

    const spawnRipple = (x, y) => {
      for (const cls of ['ripple', 'ripple is-secondary']) {
        const el = document.createElement('div');
        el.className = cls;
        el.style.left = x + 'px';
        el.style.top = y + 'px';
        stage.appendChild(el);
        setTimeout(() => el.remove(), 800);
      }
    };

    const tick = () => {
      const dx = targetX - curX;
      const dy = targetY - curY;
      // Critically damped spring for silky, natural pointer flight
      const stiffness = 0.22;
      const damping = 0.64;
      vx = (vx + dx * stiffness) * damping;
      vy = (vy + dy * stiffness) * damping;
      curX += vx;
      curY += vy;

      const speed = Math.hypot(vx, vy);
      const dist = Math.hypot(dx, dy);
      if (pendingClick && dist < 8) {
        const clickPt = pendingClick;
        pendingClick = null;
        triggerClickPress(clickPt.x, clickPt.y);
      }
      if (dist < 0.35 && speed < 0.2) {
        curX = targetX;
        curY = targetY;
        vx = 0;
        vy = 0;
      }

      // Subtle pseudo-3D velocity banking (capped so it feels physical, never cartoonish)
      const tiltY = Math.max(-13, Math.min(13, vx * 0.55));
      const tiltX = Math.max(-11, Math.min(11, -vy * 0.45));
      const bankZ = Math.max(-7, Math.min(7, vx * 0.18));
      const liftScale = 1 + Math.min(0.06, speed * 0.0022);

      // Anchor SVG dart tip (4, 4) right on (curX, curY)
      cursorRoot.style.transform = 'translate3d(' + (curX - 4).toFixed(1) + 'px,' + (curY - 4).toFixed(1) + 'px,0)';
      cursorRig.style.transform =
        'perspective(240px) rotateX(' + tiltX.toFixed(1) + 'deg) rotateY(' + tiltY.toFixed(1) + 'deg) rotateZ(' + bankZ.toFixed(1) + 'deg) scale(' + liftScale.toFixed(3) + ')';

      // Secondary spring for action pill (keeps inside display bounds)
      const desiredPillX = Math.min(window.innerWidth - 220, Math.max(12, curX + 26));
      const desiredPillY = Math.min(window.innerHeight - 40, Math.max(12, curY + 28));
      pillX += (desiredPillX - pillX) * 0.28;
      pillY += (desiredPillY - pillY) * 0.28;
      actionPill.style.transform = 'translate3d(' + pillX.toFixed(1) + 'px,' + pillY.toFixed(1) + 'px,0)';

      // Short fading comet trail only while moving briskly
      if (visible && speed > 1.8) {
        trail.push({ x: curX, y: curY });
        if (trail.length > 10) trail.shift();
      } else if (trail.length > 0) {
        trail.shift();
      }
      if (trail.length >= 2) {
        let d = 'M ' + trail[0].x.toFixed(1) + ' ' + trail[0].y.toFixed(1);
        for (let i = 1; i < trail.length; i++) {
          d += ' L ' + trail[i].x.toFixed(1) + ' ' + trail[i].y.toFixed(1);
        }
        trailPath.setAttribute('d', d);
      } else {
        trailPath.setAttribute('d', '');
      }

      if (visible || trail.length > 0 || Math.hypot(targetX - curX, targetY - curY) > 0.5) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const ensureLoop = () => {
      if (!rafId) rafId = requestAnimationFrame(tick);
    };

    window.__OPENTV_CURSOR_UPDATE__ = (cmd) => {
      if (!cmd || cmd.action === 'hide') {
        visible = false;
        cursorRoot.classList.remove('is-visible');
        actionPill.classList.remove('is-visible');
        targetBox.classList.remove('is-visible', 'is-guide');
        trail.length = 0;
        trailPath.setAttribute('d', '');
        return;
      }
      const nx = typeof cmd.x === 'number' ? cmd.x : targetX;
      const ny = typeof cmd.y === 'number' ? cmd.y : targetY;
      if (!visible) {
        // Start slightly offset from target so first appearance has a crisp arrival glide
        curX = nx - 34;
        curY = ny + 26;
        pillX = curX + 26;
        pillY = curY + 28;
      }
      targetX = nx;
      targetY = ny;
      visible = true;
      cursorRoot.classList.add('is-visible');

      const isGuide = cmd.action === 'guide' || cmd.mode === 'guide';
      actionPill.classList.toggle('is-guide', isGuide);
      if (cmd.label && String(cmd.label).trim()) {
        actionText.textContent = String(cmd.label).trim();
        actionPill.classList.add('is-visible');
      } else {
        actionPill.classList.remove('is-visible');
      }

      if (cmd.rect && cmd.rect.width > 0 && cmd.rect.height > 0) {
        targetBox.style.left = cmd.rect.x + 'px';
        targetBox.style.top = cmd.rect.y + 'px';
        targetBox.style.width = cmd.rect.width + 'px';
        targetBox.style.height = cmd.rect.height + 'px';
        targetBox.classList.toggle('is-guide', isGuide);
        targetBox.classList.add('is-visible');
      } else {
        targetBox.classList.remove('is-visible', 'is-guide');
      }

      if (cmd.action === 'click') {
        if (Math.hypot(nx - curX, ny - curY) < 12) {
          pendingClick = null;
          triggerClickPress(nx, ny);
        } else {
          pendingClick = { x: nx, y: ny };
        }
      } else {
        pendingClick = null;
      }
      ensureLoop();
    };
  </script>
</body>
</html>`;
}

export function closeCursorOverlayWindow(): void {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.close();
  }
  overlayWin = null;
  overlayReady = null;
  overlayBounds = null;
}

async function ensureOverlayWindow(
  targetDisplayBounds: { x: number; y: number; width: number; height: number },
  electronApi: CursorOverlayElectronApi,
): Promise<ElectronBrowserWindow> {
  const { BrowserWindow: BW } = electronApi;
  if (overlayWin && !overlayWin.isDestroyed()) {
    if (
      !overlayBounds ||
      overlayBounds.x !== targetDisplayBounds.x ||
      overlayBounds.y !== targetDisplayBounds.y ||
      overlayBounds.width !== targetDisplayBounds.width ||
      overlayBounds.height !== targetDisplayBounds.height
    ) {
      overlayBounds = targetDisplayBounds;
      overlayWin.setBounds(targetDisplayBounds);
    }
    if (overlayReady) await overlayReady;
    return overlayWin;
  }

  overlayBounds = targetDisplayBounds;
  const win = new BW({
    x: targetDisplayBounds.x,
    y: targetDisplayBounds.y,
    width: targetDisplayBounds.width,
    height: targetDisplayBounds.height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    hasShadow: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  try {
    win.setIgnoreMouseEvents(true, { forward: true });
    win.setAlwaysOnTop(true, 'screen-saver', 1);
    // CRITICAL on macOS: `skipTransformProcessType: true` prevents Electron from
    // flipping the app's ApplicationType from Foreground to UIElement, which would
    // remove the Dock icon and push the main window behind other apps.
    win.setVisibleOnAllWorkspaces(true, {
      visibleOnFullScreen: true,
      skipTransformProcessType: true,
    });
  } catch {
    // fail-open: platform-specific workspace/always-on-top flags are best-effort.
  }

  overlayWin = win;
  if (!quitHookAttached) {
    quitHookAttached = true;
    app?.once?.('before-quit', closeCursorOverlayWindow);
  }
  win.on('closed', () => {
    if (overlayWin === win) {
      overlayWin = null;
      overlayReady = null;
      overlayBounds = null;
    }
  });

  const html = buildCursorOverlayHtml();
  overlayReady = win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).then(() => undefined);
  await overlayReady;
  return win;
}

export async function updateSystemCursorOverlay(
  payload: CursorOverlayPayload,
  mainWindow: ElectronBrowserWindow | null,
  electronApi: CursorOverlayElectronApi = { BrowserWindow, screen },
): Promise<void> {
  if (hideTimer) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
  if (payload.action === 'hide') {
    if (overlayWin && !overlayWin.isDestroyed()) {
      void overlayWin.webContents
        .executeJavaScript('window.__OPENTV_CURSOR_UPDATE__ && window.__OPENTV_CURSOR_UPDATE__({action:"hide"}); true;')
        .catch(() => { /* fail-open: overlay window may already be closing */ });
      hideTimer = setTimeout(() => {
        hideTimer = null;
        if (overlayWin && !overlayWin.isDestroyed()) overlayWin.hide();
      }, 220);
    }
    return;
  }

  const contentBounds =
    mainWindow && !mainWindow.isDestroyed() ? mainWindow.getContentBounds() : null;
  const isViewport = payload.space !== 'screen' && Boolean(contentBounds);
  const screenX = isViewport && contentBounds ? contentBounds.x + (payload.x ?? 0) : (payload.x ?? 0);
  const screenY = isViewport && contentBounds ? contentBounds.y + (payload.y ?? 0) : (payload.y ?? 0);

  const display = electronApi.screen.getDisplayNearestPoint({
    x: Math.round(screenX),
    y: Math.round(screenY),
  }) ?? electronApi.screen.getPrimaryDisplay();
  const bounds = display.bounds;

  const win = await ensureOverlayWindow(bounds, electronApi);
  if (win.isDestroyed()) return;

  const localX = screenX - bounds.x;
  const localY = screenY - bounds.y;
  const localRect = payload.rect
    ? {
        x: (isViewport && contentBounds ? contentBounds.x + payload.rect.x : payload.rect.x) - bounds.x,
        y: (isViewport && contentBounds ? contentBounds.y + payload.rect.y : payload.rect.y) - bounds.y,
        width: payload.rect.width,
        height: payload.rect.height,
      }
    : undefined;

  if (!win.isVisible()) {
    win.showInactive();
  }
  win.moveTop?.();

  const wirePayload = {
    action: payload.action,
    x: localX,
    y: localY,
    label: payload.label,
    mode: payload.mode,
    rect: localRect,
  };
  await win.webContents
    .executeJavaScript(
      `window.__OPENTV_CURSOR_UPDATE__ && window.__OPENTV_CURSOR_UPDATE__(${JSON.stringify(wirePayload)}); true;`,
    )
    .catch(() => { /* fail-open: overlay renderer may reload or close mid-frame */ });

  const autoHideMs = typeof payload.autoHideMs === 'number' ? payload.autoHideMs : 3200;
  if (autoHideMs > 0) {
    hideTimer = setTimeout(() => {
      hideTimer = null;
      void updateSystemCursorOverlay({ action: 'hide' }, mainWindow, electronApi);
    }, autoHideMs);
  }
}
