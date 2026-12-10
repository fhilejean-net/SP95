import {
  COL_VILLAGE,
  DIRT_TRACKS,
  DRIFT_PAD,
  MOUNTAIN_MAP,
  MOUNTAIN_ROADS,
  RACE_START,
  SAMPLED_ROADS,
  SUMMIT,
  WORLD_SIZE,
  CIRCUIT,
} from '../world/layout.ts';
import { Race, type RaceSnapshot } from './race.ts';
import { formatDelta, formatSector, type SectorSnapshot } from './sectors.ts';
import type { GearKeys } from '../core/input.ts';

export type GameMode = 'menu' | 'free' | 'race';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing HUD element #${id}`);
  return node as T;
}

export class Hud {
  private modeBadge = el('mode-badge');
  private racePanel = el('race-panel');
  private raceLap = el('race-lap');
  private raceTime = el('race-time');
  private raceBest = el('race-best');
  private sectorPanel = el('sector-panel');
  private sectorRef = el('sector-ref');
  private sectorRowsContainer = el('sector-rows');
  /** Les lignes sont créées selon le circuit : trois sur la piste plate, neuf sur Suzuka. */
  private sectorRows: HTMLElement[] = [];
  private sectorCells: {
    row: HTMLElement;
    time: HTMLSpanElement | null;
    delta: HTMLSpanElement | null;
  }[] = [];
  private sectorNames: string[] = [];
  private driftLapPanel = el('drift-lap-panel');
  private driftLapPoints = el('drift-lap-points');
  private driftLapRef = el('drift-lap-ref');
  private driftLapDelta = el('drift-lap-delta');
  private driftTotal = el('drift-total');
  private driftPanel = el('drift-panel');
  private driftPoints = el('drift-points');
  private driftMult = el('drift-mult');
  private driftWrap = el('drift-total-wrap');
  private stuntWrap = el('stunt-total-wrap');
  private stuntPanel = el('stunt-panel');
  private stuntTotal = el('stunt-total');
  private stuntPoints = el('stunt-points');
  private stuntMult = el('stunt-mult');
  private stuntLabel = el('stunt-label');
  private stuntAngle = el('stunt-angle');
  private bikePreset = el('bike-preset');
  private tcsChip = el('tcs-chip');
  private absChip = el('abs-chip');
  private gearModeChip = el('gear-mode-chip');
  private gearKeysChip = el('gear-keys-chip');
  private gearUp = el('gear-up');
  private gearDown = el('gear-down');
  /** Rôle des flèches : passages de boîte ou conduite. */
  private gearKeys: GearKeys = 'arrows';
  /** Véhicule courant : l'aide dépend de la boîte et de la moto. */
  private vehicle: 'car' | 'bike' = 'car';
  private wheelieChip = el('wheelie-chip');
  private hint = el('hint');
  private speedValue = el('speed-value');
  private gearValue = el('gear');
  private rpmFill = el('rpm-fill');
  private rpmValue = el('rpm-value');
  private rpmReadout = el('rpm-readout');
  private rpmMax = el('rpm-max');
  private message = el('message');
  private minimap = el<HTMLCanvasElement>('minimap');
  private minimapBase: HTMLCanvasElement;
  /** Contexte 2D gardé : le redemander à chaque image coûtait un aller-retour. */
  private minimapCtx: CanvasRenderingContext2D | null;
  private messageTimer = 0;
  private messageSeq = 0;
  private mapScale = 1;
  private mapCenter = 0;
  private lastSpeed = -1;
  private lastGear = -99;
  private lastRpm = -1;
  private lastDriftTotal = Number.NaN;
  private lastDriftPoints = Number.NaN;
  private lastDriftMult = Number.NaN;
  private lastStuntTotal = Number.NaN;
  private lastStuntPoints = Number.NaN;
  private lastStuntMult = Number.NaN;
  private lastStuntAngle = Number.NaN;
  private lastStuntDeep = false;
  private lastDriftLapKey = '';
  /** Le panneau des tours sert aussi de chrono en conduite libre chronométrée. */
  private chrono = false;
  /** Tracé de la piste dessinée par le jeu, s'il y en a une sur cette carte. */
  private circuit: { x: number; z: number }[] | null = null;
  private circuitClosed = true;
  /** Portes de secteur, dessinées comme de petits repères sur la carte. */
  private circuitMarkers: { x: number; z: number }[] = [];
  /** Centre du cadrage de la mini-carte (0,0 = repère du monde de la ville). */
  private mapOffsetX = 0;
  private mapOffsetZ = 0;

  constructor() {
    // Les trois lignes du HTML servent de base ; les circuits plus longs en
    // ajoutent, sans recréer celles qui existent déjà.
    this.sectorRows = Array.from(
      this.sectorRowsContainer.querySelectorAll<HTMLElement>('.sector-row'),
    );
    this.sectorCells = this.sectorRows.map((row) => ({
      row,
      time: row.querySelector('.sector-time') as HTMLSpanElement | null,
      delta: row.querySelector('.sector-delta') as HTMLSpanElement | null,
    }));
    this.ensureSectorRows(3);
    this.minimapBase = document.createElement('canvas');
    this.minimapBase.width = this.minimap.width;
    this.minimapBase.height = this.minimap.height;
    this.minimapCtx = this.minimap.getContext('2d');
    this.mapCenter = this.minimap.width / 2;
    // The col reaches the far corner, so the whole world has to fit.
    this.mapScale = (this.minimap.width - 10) / (WORLD_SIZE + 120);
    this.drawMinimapBase();
  }

  /**
   * Cadre la mini-carte sur une piste dessinée par le jeu et en trace l'axe.
   * Sans ça, la carte du circuit héritait de l'échelle de la ville et la piste
   * n'y occupait que quelques pixels, hors du cadre.
   */
  setCircuit(
    samples: { x: number; z: number }[],
    closed = true,
    markers: { x: number; z: number }[] = [],
  ): void {
    this.circuit = samples;
    this.circuitClosed = closed;
    this.circuitMarkers = markers;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const point of samples) {
      if (point.x < minX) minX = point.x;
      if (point.x > maxX) maxX = point.x;
      if (point.z < minZ) minZ = point.z;
      if (point.z > maxZ) maxZ = point.z;
    }
    this.mapOffsetX = (minX + maxX) / 2;
    this.mapOffsetZ = (minZ + maxZ) / 2;
    this.mapScale =
      (this.minimap.width - 18) / (Math.max(maxX - minX, maxZ - minZ) + 90);
    this.drawMinimapBase();
  }

  /**
   * Trace le tracé en courbe de Catmull-Rom. Les portes de Suzuka ne sont que
   * huit points : reliés à la règle, ils donnaient un polygone anguleux qui ne
   * ressemblait pas à un circuit. La spline passe par chaque point et arrondit
   * les enchaînements, sans ajouter de données au modèle.
   */
  private traceCircuit(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    scale: number,
  ): void {
    const points = this.circuit;
    if (!points || points.length < 2) return;
    const count = points.length;
    const steps = count > 24 ? 4 : 12;
    const pointAt = (index: number) => {
      const point = points[index];
      return {
        x: cx + (point.x - this.mapOffsetX) * scale,
        y: cy + (point.z - this.mapOffsetZ) * scale,
      };
    };
    const wrap = (index: number): number => {
      if (this.circuitClosed) return (index + count) % count;
      return Math.max(0, Math.min(count - 1, index));
    };
    // Une passe par segment : p1 → p2, encadré par p0 et p3.
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const p0 = pointAt(wrap(i - 1));
      const p1 = pointAt(i);
      const p2 = pointAt(wrap(i + 1));
      const p3 = pointAt(wrap(i + 2));
      if (i === 0) ctx.moveTo(p1.x, p1.y);
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const t2 = t * t;
        const t3 = t2 * t;
        const x =
          0.5 *
          (2 * p1.x +
            (-p0.x + p2.x) * t +
            (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
            (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
        const y =
          0.5 *
          (2 * p1.y +
            (-p0.y + p2.y) * t +
            (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
            (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
        ctx.lineTo(x, y);
      }
    }
    if (this.circuitClosed) ctx.closePath();
  }

  private drawMinimapBase(): void {
    const ctx = this.minimapBase.getContext('2d');
    if (!ctx) return;
    const cx = this.mapCenter;
    const cy = this.mapCenter;
    const s = this.mapScale;
    ctx.clearRect(0, 0, this.minimapBase.width, this.minimapBase.height);

    // Piste dessinée par le jeu : un trait double, la ligne de départ en tête.
    if (this.circuit) {
      this.traceCircuit(ctx, cx, cy, s);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(226,232,240,0.85)';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(18,20,24,0.92)';
      ctx.lineWidth = 4.2;
      ctx.stroke();

      // Les portes de secteur : de petits points orange sur le tracé. Sur
      // Suzuka, ils montrent où le tour se découpe, comme les secteurs d'un
      // jeu de course.
      ctx.fillStyle = 'rgba(242,163,60,0.82)';
      for (const marker of this.circuitMarkers) {
        ctx.beginPath();
        ctx.arc(
          cx + (marker.x - this.mapOffsetX) * s,
          cy + (marker.z - this.mapOffsetZ) * s,
          1.7,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }

      // Ligne de départ-arrivée : un petit quadrillage perpendiculaire au cap
      // de la piste, lisible même sur une carte de 120 px.
      const start = this.circuit[0];
      const next = this.circuit[1] ?? start;
      const angle = Math.atan2(next.z - start.z, next.x - start.x);
      const startX = cx + (start.x - this.mapOffsetX) * s;
      const startY = cy + (start.z - this.mapOffsetZ) * s;
      ctx.save();
      ctx.translate(startX, startY);
      ctx.rotate(angle);
      for (let i = -2; i < 2; i++) {
        ctx.fillStyle = i % 2 === 0 ? '#f6f2e7' : '#121418';
        ctx.fillRect(-2.2, i * 2, 4.4, 2);
      }
      ctx.restore();
      ctx.beginPath();
      ctx.arc(startX, startY, 3.4, 0, Math.PI * 2);
      ctx.strokeStyle = '#f2a33c';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      return;
    }

    // La carte du circuit n'a que son emprise : sa dalle, en pointillés. Rien
    // d'autre n'existe autour, la mini-carte de la ville ne doit pas s'y
    // superposer (ses routes sont dans les données, pas dans ce monde-ci).
    if (CIRCUIT.active) {
      const circuitHalfX = CIRCUIT.plateHalfX * CIRCUIT.scale;
      const circuitHalfZ = CIRCUIT.plateHalfZ * CIRCUIT.scale;
      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.strokeStyle = 'rgba(226,232,240,0.55)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(
        cx + (CIRCUIT.cx - circuitHalfX) * s,
        cy + (CIRCUIT.cz - circuitHalfZ) * s,
        circuitHalfX * 2 * s,
        circuitHalfZ * 2 * s,
      );
      ctx.restore();
      return;
    }

    for (const road of SAMPLED_ROADS) {
      if (road.def.id === 'ring') continue;
      ctx.beginPath();
      for (let i = 0; i < road.points.length; i++) {
        const p = road.points[i];
        const x = cx + p.x * s;
        const y = cy + p.z * s;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = road.def.kind === 'city' ? 'rgba(150,160,172,0.5)' : 'rgba(170,180,192,0.6)';
      ctx.lineWidth = road.def.kind === 'city' ? 1.6 : 2.4;
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    for (const road of MOUNTAIN_ROADS) {
      ctx.beginPath();
      for (let i = 0; i < road.points.length; i++) {
        const p = road.points[i];
        const x = cx + p.x * s;
        const y = cy + p.z * s;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = 'rgba(242,163,60,0.75)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    for (const road of DIRT_TRACKS) {
      ctx.beginPath();
      for (let i = 0; i < road.points.length; i++) {
        const p = road.points[i];
        const x = cx + p.x * s;
        const y = cy + p.z * s;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      if (road.def.closed) ctx.closePath();
      ctx.strokeStyle = 'rgba(176,131,80,0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const summitRadius = Math.max(3, SUMMIT.radius * s);
    ctx.beginPath();
    ctx.arc(cx + SUMMIT.cx * s, cy + SUMMIT.cz * s, summitRadius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(242,163,60,0.22)';
    ctx.fill();
    // Le village du bas est l'autre extrémité du col : un point chaud sur la
    // mini-carte vaut mieux qu'un tracé qui s'arrête dans la forêt.
    if (MOUNTAIN_MAP) {
      const villageRadius = Math.max(3, COL_VILLAGE.radius * s);
      ctx.beginPath();
      ctx.arc(cx + COL_VILLAGE.cx * s, cy + COL_VILLAGE.cz * s, villageRadius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(242,163,60,0.16)';
      ctx.fill();
    }

    const ring = SAMPLED_ROADS.find((r) => r.def.id === 'ring');
    if (ring) {
      ctx.beginPath();
      for (let i = 0; i <= ring.points.length; i++) {
        const p = ring.points[i % ring.points.length];
        const x = cx + p.x * s;
        const y = cy + p.z * s;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(242,163,60,0.8)';
      ctx.lineWidth = 3.2;
      ctx.stroke();
    }

    // Drift pad.
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(
      cx + (DRIFT_PAD.cx - DRIFT_PAD.halfX) * s,
      cy + (DRIFT_PAD.cz - DRIFT_PAD.halfZ) * s,
      DRIFT_PAD.halfX * 2 * s,
      DRIFT_PAD.halfZ * 2 * s,
    );

    // Start line tick.
    ctx.fillStyle = '#f6f2e7';
    ctx.fillRect(cx + RACE_START.x * s - 1.5, cy + RACE_START.z * s - 1.5, 3, 3);
  }

  /** `track` remplace le libellé du mode quand la carte n'est pas la ville. */
  setMode(mode: GameMode, track?: string): void {
    this.racePanel.classList.toggle('hidden', mode !== 'race' && !this.chrono);
    this.modeBadge.textContent =
      track ??
      (mode === 'race' ? 'Course · 2 tours' : mode === 'free' ? 'Conduite libre' : 'SP95');
  }

  updateSpeed(kmh: number, gear: number, rpm: number, redline: number, limiter = false): void {
    const rounded = Math.round(kmh);
    if (rounded !== this.lastSpeed) {
      this.speedValue.textContent = String(rounded);
      this.lastSpeed = rounded;
    }
    if (gear !== this.lastGear) {
      this.gearValue.textContent = gear === -1 ? 'R' : gear === 0 ? 'N' : String(gear);
      this.lastGear = gear;
    }
    const shown = Math.round(rpm / 10) * 10;
    if (shown !== this.lastRpm) {
      this.lastRpm = shown;
      this.rpmValue.textContent = shown.toLocaleString('fr-FR');
      this.rpmReadout.classList.toggle('redline', rpm > redline * 0.93);
    }
    // Le rupteur coupe et relance le moteur : l'aiguille le dit aussi, pas
    // seulement le son. La classe clignote pendant la fenêtre de coupure.
    this.rpmReadout.classList.toggle('limiter', limiter);
    const ratio = redline > 0 ? rpm / redline : 0;
    this.rpmFill.style.width = `${Math.max(2, Math.min(100, ratio * 100))}%`;
  }

  /** Redline follows the garage spec: a Stage 3 engine does not rev like stock. */
  setRedline(redline: number): void {
    this.rpmMax.textContent = `/ ${redline.toLocaleString('fr-FR')}`;
  }

  updateDrift(pending: number, total: number, multiplier: number, active: boolean): void {
    const points = Math.round(pending);
    const banked = Math.round(total);
    // Le score se relit douze fois par seconde : n'écrire que ce qui change
    // évite de remplacer des nœuds de texte identiques à chaque battement.
    if (banked !== this.lastDriftTotal) {
      this.driftTotal.textContent = String(banked);
      this.lastDriftTotal = banked;
    }
    this.driftPanel.classList.toggle('active', active || pending > 10);
    if (points !== this.lastDriftPoints) {
      this.driftPoints.textContent = String(points);
      this.lastDriftPoints = points;
    }
    if (multiplier !== this.lastDriftMult) {
      this.driftMult.textContent = `×${multiplier}`;
      this.lastDriftMult = multiplier;
    }
  }

  /**
   * Swaps the whole scoring language: a car banks drifts, a bike banks
   * wheelies, and the two panels never show at once.
   */
  setVehicle(kind: 'car' | 'bike'): void {
    this.vehicle = kind;
    const bike = kind === 'bike';
    this.driftWrap.classList.toggle('hidden', bike);
    this.stuntWrap.classList.toggle('hidden', !bike);
    this.driftPanel.classList.toggle('hidden', bike);
    this.stuntPanel.classList.toggle('hidden', !bike);
    this.tcsChip.classList.toggle('hidden', bike);
    this.absChip.classList.toggle('hidden', bike);
    this.wheelieChip.classList.toggle('hidden', !bike);
    // Les trois modes de conduite sont des réglages de voiture : sur la moto,
    // le bandeau disparaît avec les autres commandes de caisse.
    document.getElementById('drive-modes')?.classList.toggle('hidden', bike);
    this.refreshHint();
    // On a bike the handbrake button has nothing to pull: it becomes the
    // one-touch wheelie, right where the thumb already is.
    const touch = document.getElementById('touch-handbrake');
    if (touch) {
      touch.textContent = bike ? 'WHEELIE' : 'DRIFT';
      touch.setAttribute('aria-label', bike ? 'Faire un wheelie' : 'Frein à main');
    }
  }

  updateStunt(
    pending: number,
    total: number,
    multiplier: number,
    active: boolean,
    deep: boolean,
    angleDeg: number,
  ): void {
    const points = Math.round(pending);
    const banked = Math.round(total);
    const angle = Math.round(angleDeg);
    if (banked !== this.lastStuntTotal) {
      this.stuntTotal.textContent = String(banked);
      this.lastStuntTotal = banked;
    }
    this.stuntPanel.classList.toggle('active', active || pending > 10);
    if (points !== this.lastStuntPoints) {
      this.stuntPoints.textContent = String(points);
      this.lastStuntPoints = points;
    }
    if (multiplier !== this.lastStuntMult) {
      this.stuntMult.textContent = `×${multiplier}`;
      this.lastStuntMult = multiplier;
    }
    if (deep !== this.lastStuntDeep) {
      this.stuntLabel.textContent = deep ? 'BAVETTE' : 'WHEELIE';
      this.stuntLabel.classList.toggle('bavette', deep);
      this.lastStuntDeep = deep;
    }
    if (angle !== this.lastStuntAngle) {
      this.stuntAngle.textContent = `${angle}°`;
      this.lastStuntAngle = angle;
    }
  }

  /** Nom du réglage monté sur la moto : preset de l'atelier ou « réglage perso ». */
  setBikePreset(label: string): void {
    this.bikePreset.textContent = label;
  }

  /** Le témoin de boîte : AUTO en automatique, MANUEL en manuel. */
  setGearMode(manual: boolean): void {
    this.gearModeChip.textContent = manual ? 'MANUEL' : 'AUTO';
    this.gearModeChip.classList.toggle('manual', manual);
    const shiftKeys = this.gearKeys === 'arrows' ? '↑ / ↓' : 'E / F';
    this.gearModeChip.title = manual
      ? `Boîte manuelle — ${shiftKeys} pour monter et descendre, ${this.gearKeys === 'arrows' ? '↓' : 'F'} à l’arrêt pour la marche arrière, J pour revenir en auto`
      : `Boîte automatique — ${shiftKeys} passent un rapport puis la boîte reprend la main, J pour passer en manuel`;
    // Les palettes restent visibles en auto : elles y tiennent le rapport
    // quelques secondes, comme sur une DSG.
    this.gearUp.classList.remove('hidden');
    this.gearDown.classList.remove('hidden');
  }

  /** Change le jeu de touches de boîte et le rappelle dans l'aide. */
  setGearKeys(mode: GearKeys): void {
    this.gearKeys = mode;
    this.gearKeysChip.textContent = mode === 'arrows' ? '↑↓' : 'E F';
    this.gearKeysChip.title =
      mode === 'arrows'
        ? 'Boîte sur ↑ / ↓ — cliquer pour conduire aux flèches et passer les rapports avec E / F'
        : 'Boîte sur E / F — cliquer pour passer les rapports avec ↑ / ↓';
    this.refreshHint();
  }

  /**
   * Une seule source pour l'aide : le véhicule et le jeu de touches de boîte.
   * Sans cela, changer de véhicule réécrivait l'aide avec E / F.
   */
  private refreshHint(): void {
    const shift = this.gearKeys === 'arrows' ? '↑/↓ vitesse (E/F aussi)' : 'E/F vitesse';
    this.hint.textContent =
      this.vehicle === 'bike'
        ? `Espace tenu = wheelie · gaz pour monter · ${shift} · J auto/manuel · S frein · C caméra · Échap menu`
        : this.gearKeys === 'arrows'
          ? `ZQSD conduire · ${shift} · J auto/manuel · C caméra · T antipatinage · B ABS · G route mouillée · V replay · X rembobiner · Souris autour du véhicule · Échap menu`
          : `ZQSD / Flèches conduire · ${shift} · J auto/manuel · C caméra · T antipatinage · B ABS · G route mouillée · V replay · X rembobiner · Souris autour du véhicule · Échap menu`;
  }

  /** The assist is on unless the driver turned it off: the chip shows both. */
  setTcs(enabled: boolean): void {
    this.tcsChip.classList.toggle('off', !enabled);
    this.tcsChip.classList.toggle('on', enabled);
    this.tcsChip.title = enabled
      ? 'Antipatinage actif — T ou le menu pause pour le couper'
      : 'Antipatinage coupé — T pour le remettre';
  }

  /** Même témoin que l'antipatinage, pour les freins : B ou le menu pause. */
  setAbs(enabled: boolean): void {
    this.absChip.classList.toggle('off', !enabled);
    this.absChip.classList.toggle('on', enabled);
    this.absChip.title = enabled
      ? 'ABS actif — B ou le menu pause pour le couper'
      : 'ABS coupé — B pour le remettre';
  }

  /**
   * Le chrono de la piste : le tour en cours, le meilleur. Sur la carte du
   * circuit, la conduite libre est chronométrée sans qu'il y ait de course à
   * gagner — c'est le panneau des tours, avec un autre libellé.
   */
  setChrono(on: boolean): void {
    this.chrono = on;
    this.racePanel.classList.toggle('hidden', !on);
  }

  updateChrono(lap: number, current: number, best: number | null): void {
    this.raceLap.textContent = lap > 0 ? String(lap) : '—';
    this.raceTime.textContent = Race.formatTime(current);
    this.raceBest.textContent = Race.formatTime(best);
  }

  /** Le panneau des secteurs suit le chrono : pas de chrono, pas de secteurs. */
  setSectors(on: boolean): void {
    this.sectorPanel.classList.toggle('hidden', !on);
  }

  /** Noms des virages : ils remplacent « S1, S2… » quand le circuit les fournit. */
  setSectorNames(names: string[]): void {
    this.sectorNames = names.slice();
    for (const [index, row] of this.sectorRows.entries()) {
      const label = row.querySelector('.sector-name');
      if (label) label.textContent = this.sectorNames[index] ?? `S${index + 1}`;
      row.title = this.sectorNames[index] ?? `Secteur ${index + 1}`;
    }
  }

  /** Crée ou retire des lignes pour suivre le nombre de secteurs du circuit. */
  private ensureSectorRows(count: number): void {
    while (this.sectorRows.length < count) {
      const index = this.sectorRows.length;
      const row = document.createElement('div');
      row.className = 'sector-row';
      row.id = `sector-row-${index + 1}`;
      row.innerHTML =
        '<span class="sector-name"></span><span class="sector-time">—</span>' +
        '<span class="sector-delta"></span>';
      const label = row.querySelector('.sector-name');
      if (label) label.textContent = this.sectorNames[index] ?? `S${index + 1}`;
      row.title = this.sectorNames[index] ?? `Secteur ${index + 1}`;
      this.sectorRowsContainer.append(row);
      this.sectorRows.push(row);
      this.sectorCells.push({
        row,
        time: row.querySelector('.sector-time') as HTMLSpanElement | null,
        delta: row.querySelector('.sector-delta') as HTMLSpanElement | null,
      });
    }
    while (this.sectorRows.length > count) {
      this.sectorRows.pop()?.remove();
      this.sectorCells.pop();
    }
  }

  /**
   * Une ligne par secteur : le temps bouclé et l'écart au meilleur tour du même
   * secteur, en vert quand on gagne, en rouge quand on perd. Le secteur en cours
   * affiche son temps qui court.
   */
  updateSectors(snapshot: SectorSnapshot): void {
    this.ensureSectorRows(snapshot.count);
    this.sectorRef.textContent =
      snapshot.reference === null ? 'réf. —' : `réf. ${Race.formatTime(snapshot.reference)}`;
    for (const [index, { row, time, delta }] of this.sectorCells.entries()) {
      if (!time || !delta) continue;
      const split = snapshot.splits[index] ?? null;
      const current = snapshot.running === index;
      row.classList.toggle('current', current);
      row.classList.remove('faster', 'slower');
      if (split) {
        time.textContent = formatSector(split.time);
        delta.textContent = split.delta === null ? '' : formatDelta(split.delta);
        if (split.delta !== null) {
          row.classList.toggle('faster', split.delta < -0.0005);
          row.classList.toggle('slower', split.delta > 0.0005);
        }
      } else {
        time.textContent = current ? formatSector(snapshot.partial) : '—';
        delta.textContent = '';
      }
    }
  }

  /**
   * En mode drift, le tour se lit en points et non en secondes : le panneau
   * remplace celui des secteurs, à la même place en haut à droite.
   */
  setDriftLap(on: boolean): void {
    this.driftLapPanel.classList.toggle('hidden', !on);
  }

  updateDriftLap(points: number, best: number | null): void {
    const shown = Math.max(0, Math.round(points));
    const delta = best === null ? 0 : shown - best;
    const key = `${shown}|${best}|${delta}`;
    if (key === this.lastDriftLapKey) return;
    this.lastDriftLapKey = key;
    this.driftLapPoints.textContent = shown.toLocaleString('fr-FR');
    this.driftLapRef.textContent =
      best === null ? 'réf. —' : `réf. ${best.toLocaleString('fr-FR')} pts`;
    this.driftLapDelta.textContent =
      best === null ? 'premier tour' : `${delta >= 0 ? '+' : ''}${delta.toLocaleString('fr-FR')} pts`;
    this.driftLapDelta.classList.toggle('faster', delta > 0);
    this.driftLapDelta.classList.toggle('slower', delta < 0);
  }

  updateRace(snapshot: RaceSnapshot | null): void {
    if (!snapshot) return;
    this.raceLap.textContent = `${Math.min(snapshot.lap, snapshot.totalLaps)} / ${snapshot.totalLaps}`;
    this.raceTime.textContent = Race.formatTime(snapshot.lapTime);
    this.raceBest.textContent = Race.formatTime(snapshot.bestLap);
  }

  drawMinimap(
    x: number,
    z: number,
    yaw: number,
    nextCheckpoint: { x: number; z: number } | null,
  ): void {
    const ctx = this.minimapCtx;
    if (!ctx) return;
    const cx = this.mapCenter;
    const cy = this.mapCenter;
    const s = this.mapScale;
    ctx.clearRect(0, 0, this.minimap.width, this.minimap.height);
    ctx.drawImage(this.minimapBase, 0, 0);

    if (nextCheckpoint) {
      const px = cx + (nextCheckpoint.x - this.mapOffsetX) * s;
      const py = cy + (nextCheckpoint.z - this.mapOffsetZ) * s;
      const pulse = 3.5 + Math.sin(performance.now() / 220) * 1.2;
      ctx.beginPath();
      ctx.arc(px, py, pulse + 2.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(242,163,60,0.22)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py, pulse, 0, Math.PI * 2);
      ctx.fillStyle = '#f2a33c';
      ctx.fill();
    }

    ctx.save();
    ctx.translate(cx + (x - this.mapOffsetX) * s, cy + (z - this.mapOffsetZ) * s);
    ctx.rotate(-yaw);
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.4, 5);
    ctx.lineTo(0, 2.6);
    ctx.lineTo(-4.4, 5);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#111418';
    ctx.stroke();
    ctx.restore();
  }

  flash(text: string, options: { accent?: boolean; duration?: number } = {}): void {
    this.message.textContent = text;
    this.message.classList.toggle('accent', options.accent ?? false);
    this.message.classList.add('show');
    this.messageTimer = options.duration ?? 1400;
    const seq = ++this.messageSeq;
    window.setTimeout(() => {
      if (this.messageSeq === seq) {
        this.message.classList.remove('show');
        this.messageTimer = 0;
      }
    }, this.messageTimer);
  }

  hideMessage(): void {
    this.messageTimer = 0;
    this.messageSeq++;
    this.message.classList.remove('show');
  }
}
