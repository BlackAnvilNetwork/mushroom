/**
 * Purely Data-Driven Combat VFX & Debug Inspection Renderer.
 * Consumes structured events from CombatRuntime (never modifies combat state).
 * Supports vfxEnabled: true | false so raw choreography can be inspected cleanly.
 */

import { getElement, getCharacterProfile } from "./profiles-and-primitives.js";
import { sampleMovePhase } from "./move-format.js";

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export class CombatVFXRenderer {
  constructor(options = {}) {
    this.vfxEnabled = options.vfxEnabled ?? true;
    this.showHitboxes = options.showHitboxes ?? false;
    this.showWeaponPath = options.showWeaponPath ?? false;
    this.ribbons = new Map(); // fighterId -> [{ x, y, life, maxLife, width, color, style, velocity }]
    this.particles = [];
    this.rings = [];
    this.bolts = [];
    this.cues = []; // bespoke multi-layer visual cues for the 20 named moves
    this.skyTint = { alpha: 0, color: "#020617" };
    this.flashAlpha = 0;
    this.flashColor = "#ffffff";
    this.maxParticles = 320;
    this._unsubscribe = null;
  }

  attach(runtime) {
    this.detach();
    this._unsubscribe = runtime.onEvent((ev) => this.handleEvent(ev, runtime));
    return this._unsubscribe;
  }

  detach() {
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
  }

  clear() {
    this.ribbons.clear();
    this.particles.length = 0;
    this.rings.length = 0;
    this.bolts.length = 0;
    this.cues.length = 0;
    this.skyTint.alpha = 0;
    this.flashAlpha = 0;
  }

  _spawnParticles(x, y, color, count, { speed = 160, upBias = 0, radius = 3.2, life = 0.55, kind = "dot" } = {}) {
    if (!this.vfxEnabled) return;
    const cap = Math.min(count, Math.max(0, this.maxParticles - this.particles.length));
    for (let i = 0; i < cap; i++) {
      const a = (Math.PI * 2 * i) / Math.max(1, cap) + (Math.random() - 0.5) * 0.7;
      const spd = speed * (0.45 + Math.random() * 0.75);
      this.particles.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - upBias,
        r: radius * (0.7 + Math.random() * 0.7),
        color,
        life,
        maxLife: life,
        kind,
      });
    }
  }

  _spawnRing(x, y, maxRadius, color, duration = 0.42, lineWidth = 4) {
    if (!this.vfxEnabled) return;
    this.rings.push({ x, y, r: 10, maxRadius, color, life: duration, maxLife: duration, lineWidth });
  }

  handleEvent(ev, runtime) {
    if (!this.vfxEnabled) return;
    const elem = getElement(ev.element || "physical");
    const charProf = ev.character ? getCharacterProfile(ev.character) : null;
    const cueId = ev.vfxSpec?.cueId || ev.moveId || "";

    if (ev.type === "moveStart") {
      const ox = ev.origin?.x ?? 300;
      const oy = ev.origin?.y ?? 280;
      const facing = ev.origin?.facing ?? 1;
      // Trigger bespoke multi-layer visual cue for named moves
      this.cues.push({
        cueId,
        element: elem.id,
        character: ev.character,
        color: ev.vfxSpec?.accentColor || elem.primaryColor,
        secondary: elem.secondaryColor,
        x: ox,
        y: oy,
        facing,
        life: 1.05,
        maxLife: 1.05,
        phase: "anticipation",
      });
      if (cueId === "divine_smite") {
        this.skyTint = { alpha: 0.62, color: "#0b0818" };
      } else if (cueId === "meteor_call") {
        this.skyTint = { alpha: 0.55, color: "#1c0a0a" };
      } else if (cueId === "perfect_parry") {
        this.skyTint = { alpha: 0.34, color: "#1e1b08" };
      }
      this._spawnParticles(ox, oy - 34, elem.primaryColor, 10, { speed: 95, upBias: 35, life: 0.42 });
    } else if (ev.type === "phaseChange") {
      for (const c of this.cues) {
        if (c.cueId === cueId) c.phase = ev.phase;
      }
      if (ev.phase === "execution" && cueId === "divine_smite") {
        this.flashAlpha = 0.75;
        this.flashColor = "#fef9c3";
        this._spawnRing(ev.origin.x + 52 * ev.origin.facing, ev.origin.y - 8, 155, "#fde047", 0.55, 6);
      } else if (ev.phase === "execution" && cueId === "shield_bash_shockwave") {
        this._spawnRing(ev.origin.x + 55 * ev.origin.facing, ev.origin.y - 4, 115, "#f59e0b", 0.45, 5);
        this._spawnParticles(ev.origin.x + 50 * ev.origin.facing, ev.origin.y - 6, "#cbd5e1", 16, { speed: 145, upBias: 55, life: 0.5 });
      } else if (ev.phase === "execution" && cueId === "spore_cloud_burst") {
        this._spawnParticles(ev.origin.x, ev.origin.y - 44, "#4ade80", 28, { speed: 130, upBias: 40, radius: 6.5, life: 0.95, kind: "spore" });
      } else if (ev.phase === "execution" && cueId === "overgrowth") {
        this._spawnRing(ev.origin.x + 30 * ev.origin.facing, ev.origin.y - 4, 165, "#22c55e", 0.65, 6);
        this._spawnParticles(ev.origin.x + 30 * ev.origin.facing, ev.origin.y - 24, "#bef264", 30, { speed: 170, upBias: 120, radius: 4.5, life: 0.95, kind: "leaf" });
      }
    } else if (ev.type === "weaponSample" && ev.trajectory) {
      const style = ev.vfxSpec?.ribbonStyle || charProf?.vfxIdentity?.ribbonStyle || elem.ribbonFlavor;
      const baseWidth = charProf?.vfxIdentity?.trailWidth || 12;
      const velBoost = clamp((ev.velocity || 240) / 360, 0.7, 1.8);
      if (!this.ribbons.has(ev.fighterId)) this.ribbons.set(ev.fighterId, []);
      const trail = this.ribbons.get(ev.fighterId);
      trail.push({
        x: ev.trajectory.x,
        y: ev.trajectory.y,
        life: 0.28,
        maxLife: 0.28,
        width: baseWidth * velBoost,
        color: ev.vfxSpec?.accentColor || elem.primaryColor,
        secondary: elem.secondaryColor,
        style,
      });
      if (trail.length > 26) trail.shift();
    } else if (ev.type === "hit") {
      const p = ev.impactPoint || { x: 400, y: 240 };
      this._spawnRing(p.x, p.y, 72 + (ev.damage || 15) * 1.4, elem.primaryColor, 0.34, 4);
      this._spawnParticles(p.x, p.y, elem.accentColor, 18, { speed: 215, upBias: 45, radius: 3.4, life: 0.48 });
      if (cueId === "claymore_arc_slash") {
        this.flashAlpha = 0.45;
        this.flashColor = "#fef08a";
        this._spawnParticles(p.x, p.y, "#fb923c", 12, { speed: 80, upBias: -25, radius: 2.6, life: 0.9, kind: "ember" });
      } else if (cueId === "piercing_arrow_volley") {
        this._spawnParticles(p.x, p.y, "#84cc16", 18, { speed: 155, upBias: 55, radius: 4, life: 0.65, kind: "leaf" });
      }
    } else if (ev.type === "perfectParry") {
      const p = ev.impactPoint || { x: 400, y: 240 };
      this.flashAlpha = 0.68;
      this.flashColor = "#fde047";
      this._spawnRing(p.x, p.y, 140, "#fde047", 0.5, 6);
      this._spawnParticles(p.x, p.y, "#fef08a", 30, { speed: 280, upBias: 40, radius: 3.2, life: 0.55 });
    } else if (ev.type === "block") {
      const p = ev.impactPoint || { x: 400, y: 240 };
      this._spawnRing(p.x, p.y, 56, "#94a3b8", 0.25, 3);
      this._spawnParticles(p.x, p.y, "#e2e8f0", 10, { speed: 140, life: 0.32 });
    } else if (ev.type === "teleport") {
      this._spawnParticles(ev.from.x, ev.from.y - 32, "#e879f9", 20, { speed: 130, upBias: 30, life: 0.48 });
      this._spawnRing(ev.to.x, ev.to.y - 32, 74, "#c084fc", 0.35, 4);
      this._spawnParticles(ev.to.x, ev.to.y - 32, "#f5d0fe", 22, { speed: 150, upBias: 50, life: 0.58 });
    } else if (ev.type === "chainJump") {
      this.bolts.push({
        x1: ev.fromPoint.x,
        y1: ev.fromPoint.y,
        x2: ev.toPoint.x,
        y2: ev.toPoint.y,
        color: "#facc15",
        life: 0.38,
        maxLife: 0.38,
      });
      this._spawnParticles(ev.toPoint.x, ev.toPoint.y, "#38bdf8", 14, { speed: 185, life: 0.38 });
    } else if (ev.type === "shatter") {
      const p = ev.impactPoint || { x: 400, y: 240 };
      this.flashAlpha = 0.5;
      this.flashColor = "#e0f2fe";
      this._spawnRing(p.x, p.y, 118, "#38bdf8", 0.45, 5);
      this._spawnParticles(p.x, p.y, "#bae6fd", 28, { speed: 240, upBias: 60, radius: 4.4, life: 0.7, kind: "shard" });
    } else if (ev.type === "ignition") {
      const p = ev.impactPoint || { x: 400, y: 240 };
      this.flashAlpha = 0.62;
      this.flashColor = "#fb923c";
      this._spawnRing(p.x, p.y, 132, "#f97316", 0.5, 6);
      this._spawnRing(p.x, p.y, 96, "#475569", 0.65, 9); // smoke ring
      this._spawnParticles(p.x, p.y, "#fde047", 28, { speed: 245, upBias: 70, radius: 4.2, life: 0.72, kind: "ember" });
    } else if (ev.type === "zoneCollapse") {
      const p = ev.impactPoint || { x: 400, y: 240 };
      this.flashAlpha = 0.55;
      this.flashColor = "#c084fc";
      this._spawnRing(p.x, p.y, 150, "#a855f7", 0.5, 6);
      this._spawnParticles(p.x, p.y, "#e9d5ff", 26, { speed: 220, life: 0.55 });
    } else if (ev.type === "heal") {
      const p = ev.impactPoint || { x: 300, y: 240 };
      this._spawnRing(p.x, p.y, 68, "#4ade80", 0.55, 3);
      this._spawnParticles(p.x, p.y, "#86efac", 18, { speed: 75, upBias: 95, radius: 3.8, life: 0.85, kind: "spore" });
    } else if (ev.type === "defeat") {
      const p = ev.impactPoint || { x: 400, y: 240 };
      this.flashAlpha = 0.5;
      this.flashColor = "#fef08a";
      this._spawnRing(p.x, p.y, 110, "#fde047", 0.65, 5);
      this._spawnParticles(p.x, p.y, "#fef9c3", 36, { speed: 95, upBias: 135, radius: 4.2, life: 1.15, kind: "spore" });
    }
  }

  update(dtSec) {
    const dt = Math.min(0.05, Math.max(0, dtSec));
    if (this.skyTint.alpha > 0) this.skyTint.alpha = Math.max(0, this.skyTint.alpha - dt * 0.72);
    if (this.flashAlpha > 0) this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.4);

    for (const [fid, pts] of this.ribbons.entries()) {
      for (let i = pts.length - 1; i >= 0; i--) {
        pts[i].life -= dt;
        if (pts[i].life <= 0) pts.splice(i, 1);
      }
      if (pts.length === 0) this.ribbons.delete(fid);
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === "spore") {
        p.vx *= 0.96;
        p.vy -= 18 * dt;
      } else if (p.kind === "ember") {
        p.vy += 45 * dt;
      } else {
        p.vy += 240 * dt;
      }
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const t = 1 - r.life / r.maxLife;
      r.r = 10 + (r.maxRadius - 10) * (1 - Math.pow(1 - t, 2));
      if (r.life <= 0) this.rings.splice(i, 1);
    }

    for (let i = this.bolts.length - 1; i >= 0; i--) {
      this.bolts[i].life -= dt;
      if (this.bolts[i].life <= 0) this.bolts.splice(i, 1);
    }

    for (let i = this.cues.length - 1; i >= 0; i--) {
      this.cues[i].life -= dt;
      if (this.cues[i].life <= 0) this.cues.splice(i, 1);
    }
  }

  /**
   * Render data-driven VFX layers onto a 2D canvas context.
   */
  render(ctx, runtime, width, height) {
    if (this.vfxEnabled) {
      ctx.save();
      // 1. Sky darken tint (Divine Smite / Meteor Call / Perfect Parry)
      if (this.skyTint.alpha > 0.01) {
        ctx.fillStyle = this.skyTint.color;
        ctx.globalAlpha = this.skyTint.alpha;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }

      // 2. Active Elemental / Summon Zones
      for (const z of runtime.zones) {
        this._renderZone(ctx, z);
      }

      // 3. Bespoke 20-move visual cues (columns, runes, meteors, roots, trees, tornadoes, etc.)
      for (const c of this.cues) {
        this._renderMoveCue(ctx, c, runtime);
      }

      // 4. Data-driven character & element ribbons
      for (const pts of this.ribbons.values()) {
        this._renderRibbonTrail(ctx, pts);
      }

      // 5. Active Projectiles
      for (const p of runtime.projectiles) {
        this._renderProjectile(ctx, p);
      }

      // 6. Chain Lightning Bolts
      for (const b of this.bolts) {
        this._renderLightningBolt(ctx, b);
      }

      // 7. Shockwave Rings
      for (const r of this.rings) {
        ctx.globalAlpha = clamp(r.life / r.maxLife, 0, 1);
        ctx.strokeStyle = r.color;
        ctx.lineWidth = r.lineWidth;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // 8. Particles
      for (const p of this.particles) {
        ctx.globalAlpha = clamp(p.life / p.maxLife, 0, 1);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        if (p.kind === "shard") {
          ctx.moveTo(p.x, p.y - p.r);
          ctx.lineTo(p.x + p.r * 0.8, p.y + p.r);
          ctx.lineTo(p.x - p.r * 0.8, p.y + p.r * 0.6);
          ctx.closePath();
        } else {
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 9. Screen impact flash
      if (this.flashAlpha > 0.01) {
        ctx.fillStyle = this.flashColor;
        ctx.globalAlpha = this.flashAlpha * 0.45;
        ctx.fillRect(0, 0, width, height);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }

    // 10. Optional Inspection Overlay (works even with VFX OFF!)
    if (this.showHitboxes || this.showWeaponPath) {
      this._renderDebugOverlay(ctx, runtime);
    }
  }

  _renderRibbonTrail(ctx, pts) {
    if (pts.length < 2) return;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const alpha = clamp(b.life / b.maxLife, 0, 1);
      const t = i / pts.length;
      ctx.globalAlpha = alpha * 0.88;

      if (b.style === "mycelialTendril") {
        // Organic branching tendril ribbon
        ctx.strokeStyle = b.color;
        ctx.lineWidth = Math.max(2, b.width * t * 0.72);
        ctx.beginPath();
        const wobble = Math.sin(i * 1.4) * 5;
        ctx.moveTo(a.x, a.y + wobble);
        ctx.lineTo(b.x, b.y - wobble);
        ctx.stroke();
      } else if (b.style === "arcaneRune" || b.style === "voidRibbon") {
        // Double luminous silk ribbon
        ctx.strokeStyle = b.secondary || "#7c3aed";
        ctx.lineWidth = Math.max(3, b.width * t * 1.25);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = "#f8fafc";
        ctx.lineWidth = Math.max(1.5, b.width * t * 0.35);
        ctx.stroke();
      } else {
        // Metallic steel / flame / radiant blade ribbon with bright core
        ctx.strokeStyle = b.color;
        ctx.lineWidth = Math.max(2.5, b.width * t);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = Math.max(1.2, b.width * t * 0.32);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _renderZone(ctx, z) {
    const t = clamp(z.remainingMs / z.durationMs, 0, 1);
    const pulse = 0.85 + 0.15 * Math.sin(z.remainingMs * 0.012);
    ctx.save();
    if (z.kind === "burnZone") {
      ctx.globalAlpha = 0.42 * t;
      ctx.fillStyle = "#ef4444";
      ctx.beginPath();
      ctx.ellipse(z.x, z.y, z.radius * pulse, z.radius * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (z.kind === "gravityWell") {
      ctx.globalAlpha = 0.8 * Math.min(1, t * 2);
      ctx.fillStyle = "#09061a";
      ctx.beginPath();
      ctx.arc(z.x, z.y, 20 + (1 - t) * 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#a855f7";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(z.x, z.y, z.radius * (0.4 + 0.6 * t), 0, Math.PI * 2);
      ctx.stroke();
      // Orbiting debris motes
      for (let i = 0; i < 7; i++) {
        const ang = (z.remainingMs * 0.008) + i * ((Math.PI * 2) / 7);
        const rad = 28 + (z.radius - 28) * t;
        ctx.fillStyle = i % 2 === 0 ? "#c084fc" : "#e2e8f0";
        ctx.beginPath();
        ctx.arc(z.x + Math.cos(ang) * rad, z.y + Math.sin(ang) * rad * 0.55, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (z.kind === "runeCircle") {
      ctx.globalAlpha = 0.72 * Math.min(1, t * 2.5);
      ctx.strokeStyle = "#c084fc";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(z.x, z.y, z.radius, z.radius * 0.3, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Floating glyph ring
      ctx.strokeStyle = "#e879f9";
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.ellipse(z.x, z.y - 26 - (1 - t) * 18, z.radius * 0.72, z.radius * 0.2, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    } else if (z.kind === "overgrowthForest") {
      ctx.globalAlpha = 0.85 * Math.min(1, t * 2);
      // Giant mushrooms & trees surging up
      for (let i = -2; i <= 2; i++) {
        const mx = z.x + i * 32;
        const h = (42 + (2 - Math.abs(i)) * 18) * Math.min(1, (1 - t) * 4 + 0.35);
        ctx.fillStyle = "#854d0e";
        ctx.fillRect(mx - 4, z.y - h, 8, h);
        ctx.fillStyle = i % 2 === 0 ? "#22c55e" : "#dc2626";
        ctx.beginPath();
        ctx.ellipse(mx, z.y - h, 18, 10, 0, Math.PI, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // sporeZone
      ctx.globalAlpha = 0.45 * t;
      ctx.fillStyle = "#22c55e";
      ctx.beginPath();
      ctx.ellipse(z.x, z.y, z.radius * pulse, z.radius * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#bbf7d0";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderMoveCue(ctx, c) {
    const p = 1 - clamp(c.life / c.maxLife, 0, 1);
    const alpha = clamp(c.life / c.maxLife, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;

    if (c.cueId === "divine_smite") {
      // Vertical gold light column
      const colX = c.x + 52 * c.facing;
      const grad = ctx.createLinearGradient(colX - 42, 0, colX + 42, 0);
      grad.addColorStop(0, "rgba(253, 224, 71, 0)");
      grad.addColorStop(0.5, "rgba(254, 249, 195, 0.85)");
      grad.addColorStop(1, "rgba(253, 224, 71, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(colX - 42, 0, 84, c.y + 8);
    } else if (c.cueId === "arcane_bolt_barrage") {
      // Three lit arcane runes
      for (let i = -1; i <= 1; i++) {
        const rx = c.x + 28 * c.facing + i * 16;
        const ry = c.y - 64 - Math.abs(i) * 10;
        ctx.strokeStyle = "#e879f9";
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(rx, ry, 9, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (c.cueId === "meteor_call") {
      // Sky crack & streaking meteor
      const tx = c.x + 168 * c.facing;
      const sx = tx - 140 * c.facing;
      const mx = sx + (tx - sx) * Math.min(1, p * 1.8);
      const my = 18 + (c.y - 24) * Math.min(1, p * 1.8);
      ctx.strokeStyle = "#fb923c";
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(sx, 12);
      ctx.lineTo(mx, my);
      ctx.stroke();
      ctx.fillStyle = "#fef08a";
      ctx.beginPath();
      ctx.arc(mx, my, 16, 0, Math.PI * 2);
      ctx.fill();
    } else if (c.cueId === "mycelium_root_snare") {
      // Racing white fungal threads
      ctx.strokeStyle = "#ecfdf5";
      ctx.lineWidth = 2.5;
      for (let i = -1; i <= 1; i++) {
        ctx.beginPath();
        ctx.moveTo(c.x, c.y - 4);
        ctx.quadraticCurveTo(c.x + 75 * c.facing, c.y - 14 + i * 9, c.x + 150 * c.facing * Math.min(1, p * 2.2), c.y - 6);
        ctx.stroke();
      }
    } else if (c.cueId === "flame_whirl") {
      // Growing fire tornado cone
      const w = 24 + p * 54;
      const h = 44 + p * 70;
      ctx.strokeStyle = "#fb923c";
      ctx.lineWidth = 4;
      for (let k = 0; k < 4; k++) {
        const y = c.y - 12 - k * (h / 4);
        ctx.beginPath();
        ctx.ellipse(c.x + 28 * c.facing, y, w * (0.45 + k * 0.18), 8, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (c.cueId === "dash_trail") {
      // Speed lines
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        const y = c.y - 14 - i * 10;
        ctx.beginPath();
        ctx.moveTo(c.x - 45 * c.facing, y);
        ctx.lineTo(c.x + 35 * c.facing, y);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  _renderProjectile(ctx, p) {
    const elem = getElement(p.element || "arcane");
    ctx.save();
    ctx.strokeStyle = elem.primaryColor;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = elem.accentColor;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _renderLightningBolt(ctx, b) {
    ctx.save();
    ctx.globalAlpha = clamp(b.life / b.maxLife, 0, 1);
    ctx.strokeStyle = b.color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(b.x1, b.y1);
    const segs = 5;
    for (let i = 1; i < segs; i++) {
      const t = i / segs;
      const mx = b.x1 + (b.x2 - b.x1) * t + ((i % 2 === 0 ? 1 : -1) * 14);
      const my = b.y1 + (b.y2 - b.y1) * t + ((i % 2 === 0 ? -1 : 1) * 11);
      ctx.lineTo(mx, my);
    }
    ctx.lineTo(b.x2, b.y2);
    ctx.stroke();
    ctx.restore();
  }

  _renderDebugOverlay(ctx, runtime) {
    ctx.save();
    for (const f of runtime.fighters.values()) {
      // Fighter hurtbox circle
      if (this.showHitboxes) {
        ctx.strokeStyle = f.team === "A" ? "rgba(56, 189, 248, 0.75)" : "rgba(248, 113, 113, 0.75)";
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(f.x, f.y - 28, f.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (!f.activeMove) continue;
      const move = f.activeMove.move;
      const sample = sampleMovePhase(move, f.activeMove.elapsedMs);

      // Weapon path spline & control points
      if (this.showWeaponPath && Array.isArray(move.phases.execution.weaponPath)) {
        const pts = move.phases.execution.weaponPath;
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < pts.length; i++) {
          const px = f.x + pts[i].x * f.facing;
          const py = f.y + pts[i].y;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
        for (const pt of pts) {
          ctx.fillStyle = "#fde047";
          ctx.beginPath();
          ctx.arc(f.x + pt.x * f.facing, f.y + pt.y, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Live collision shapes
      if (this.showHitboxes) {
        const active = sample.inCollision;
        ctx.strokeStyle = active ? "#ef4444" : "rgba(250, 204, 21, 0.55)";
        ctx.fillStyle = active ? "rgba(239, 68, 68, 0.22)" : "rgba(250, 204, 21, 0.08)";
        ctx.lineWidth = active ? 2.5 : 1.5;
        for (const s of move.phases.collisionWindow.shapes || []) {
          const sx = f.x + (s.offsetX || 0) * f.facing;
          const sy = f.y + (s.offsetY || 0);
          ctx.beginPath();
          if (s.type === "circle" || s.type === "zone") {
            ctx.arc(sx, sy, s.radius || 60, 0, Math.PI * 2);
          } else if (s.type === "box") {
            ctx.rect(sx - (s.width || 60) * 0.5, sy - (s.height || 50) * 0.5, s.width || 60, s.height || 50);
          } else if (s.type === "ray") {
            const w = (s.width || 240) * f.facing;
            ctx.rect(f.facing > 0 ? sx : sx + w, sy - (s.height || 44) * 0.5, Math.abs(w), s.height || 44);
          } else if (s.type === "arc") {
            const half = (s.arcSpan || 1.6) * 0.5;
            const baseAngle = f.facing > 0 ? (s.angle || 0) : Math.PI - (s.angle || 0);
            ctx.moveTo(sx, sy);
            ctx.arc(sx, sy, s.radius || 80, baseAngle - half, baseAngle + half);
            ctx.closePath();
          }
          ctx.fill();
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }
}
