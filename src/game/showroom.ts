import { CARS, carThumb, type CarDef, type CarId } from './cars.ts';
import { describeSetup, type Setup } from './tuning.ts';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing showroom element #${id}`);
  return node as T;
}

/**
 * Le showroom, en carrousel : une grande photo de la voiture, sa fiche à côté,
 * et le parc en bande de vignettes dessous.
 *
 * Parcourir ne charge **aucune** géométrie : les vignettes sont des images
 * rendues hors ligne depuis les GLB (`scripts/car-thumbs.mjs`). Le modèle 3D
 * n'est chargé qu'au clic sur « Conduire » ou « Mettre au garage », ce qui
 * laisse le carrousel instantané même sur un téléphone.
 */
export class Showroom {
  private overlay = el('showroom');
  private stage: HTMLElement = el('showroom-stage');
  private image: HTMLImageElement = el('showroom-image') as HTMLImageElement;
  private tag: HTMLElement = el('showroom-tag');
  private name: HTMLElement = el('showroom-name');
  private origin: HTMLElement = el('showroom-origin');
  private detail: HTMLElement = el('showroom-detail');
  private stats: HTMLElement = el('showroom-stats');
  private driveLine: HTMLElement = el('showroom-drive');
  private strip: HTMLElement = el('showroom-list');
  private count: HTMLElement = el('showroom-count');
  private badge: HTMLElement = el('showroom-badge');
  private drive: HTMLButtonElement = el('btn-showroom-drive') as HTMLButtonElement;
  private pickButton: HTMLButtonElement = el('btn-showroom-pick') as HTMLButtonElement;
  /** Voiture mise en avant : celle dont la photo et la fiche sont affichées. */
  private selection: CarId;
  private setup: Setup;
  private readonly loadingCars = new Set<CarId>();
  private readonly cards = new Map<CarId, HTMLButtonElement>();
  private swipe: { x: number; y: number; id: number } | null = null;
  private readonly onKey = (event: KeyboardEvent): void => this.handleKey(event);

  constructor(
    setup: Setup,
    private car: CarDef,
    private readonly onPick: (id: CarId) => void,
    private readonly onDrive: (id: CarId) => void,
    private readonly onClose: () => void = () => {},
  ) {
    this.setup = { ...setup };
    this.selection = car.id;
    this.buildStrip();
    el('btn-showroom-prev').addEventListener('click', () => this.step(-1));
    el('btn-showroom-next').addEventListener('click', () => this.step(1));
    this.strip.addEventListener('click', (event) => {
      const card = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-car]');
      if (!card) return;
      this.highlight(card.dataset.car as CarId, true);
    });
    this.pickButton.addEventListener('click', () => this.pick());
    this.drive.addEventListener('click', () => {
      if (this.loadingCars.has(this.selection)) return;
      this.onDrive(this.selection);
    });
    el('btn-showroom-close').addEventListener('click', () => this.close());
    this.image.addEventListener('error', () => this.stage.classList.add('no-art'));
    this.bindSwipe();
    window.addEventListener('keydown', this.onKey);
  }

  get isOpen(): boolean {
    return !this.overlay.classList.contains('hidden');
  }

  open(setup: Setup): void {
    this.setup = { ...setup };
    this.selection = this.car.id;
    this.overlay.classList.remove('hidden');
    this.refresh();
  }

  close(): void {
    this.overlay.classList.add('hidden');
    if (this.onClose) this.onClose();
  }

  /** La voiture demandée est chargée : la pastille « au volant » suit. */
  setCar(car: CarDef): void {
    this.car = car;
    this.loadingCars.delete(car.id);
    if (this.isOpen) this.refresh();
  }

  /** Un chargement de modèle est en cours, même si l'on a quitté le showroom. */
  markLoading(id: CarId): void {
    this.loadingCars.add(id);
    if (this.isOpen) this.refresh();
  }

  /** Le chargement a échoué : la vignette redevient normale. */
  clearPending(id?: CarId): void {
    if (id) this.loadingCars.delete(id);
    else this.loadingCars.clear();
    if (this.isOpen) this.refresh();
  }

  private get selected(): CarDef {
    return CARS.find((entry) => entry.id === this.selection) ?? this.car;
  }

  private buildStrip(): void {
    const fragment = document.createDocumentFragment();
    for (const car of CARS) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'car-card';
      card.dataset.car = car.id;
      card.setAttribute('role', 'option');
      card.setAttribute('aria-label', car.label);

      const img = document.createElement('img');
      img.src = carThumb(car.id);
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.draggable = false;
      img.addEventListener('error', () => img.remove());

      const label = document.createElement('span');
      label.className = 'car-card-name';
      label.textContent = car.label;

      card.append(img, label);
      fragment.append(card);
      this.cards.set(car.id, card);
    }
    this.strip.replaceChildren(fragment);
  }

  private handleKey(event: KeyboardEvent): void {
    if (!this.isOpen) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      // Parcourir ne charge rien : seule l'image change, instantanément.
      this.step(event.key === 'ArrowRight' ? 1 : -1);
      event.preventDefault();
      return;
    }
    if (event.key === 'Enter') {
      // Les boutons du pied gardent leur action native (Fermer, Conduire…).
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('.showroom-foot')) return;
      event.preventDefault();
      this.drive.click();
    }
  }

  /** Avance ou recule d'une voiture, en bouclant aux deux extrémités. */
  private step(direction: number): void {
    const index = CARS.findIndex((entry) => entry.id === this.selection);
    const next = CARS[(index + direction + CARS.length) % CARS.length];
    this.highlight(next.id, true);
  }

  private highlight(id: CarId, reveal = false): void {
    if (!CARS.some((entry) => entry.id === id)) return;
    if (id === this.selection) {
      if (reveal) this.reveal();
      return;
    }
    this.selection = id;
    this.refresh();
    if (reveal) this.reveal();
  }

  /** Charge la voiture mise en avant ; l'écran reste ouvert. */
  private pick(): void {
    if (this.loadingCars.has(this.selection) || this.selection === this.car.id) return;
    this.loadingCars.add(this.selection);
    this.refresh();
    this.onPick(this.selection);
  }

  private refresh(): void {
    const car = this.selected;
    const index = CARS.findIndex((entry) => entry.id === car.id);
    this.count.textContent = `${index + 1} / ${CARS.length}`;

    const source = carThumb(car.id);
    if (this.image.getAttribute('src') !== source) {
      this.stage.classList.remove('no-art');
      this.image.src = source;
    }
    this.image.alt = car.label;

    const loaded = car.id === this.car.id;
    const loading = this.loadingCars.has(car.id);
    this.tag.textContent = loaded ? 'Au volant' : 'Aperçu';
    this.badge.classList.toggle('hidden', !loaded && !loading);
    this.badge.textContent = loading ? 'Chargement…' : 'Au volant';
    this.name.textContent = car.label;
    this.origin.textContent = car.origin ?? 'SP95';
    this.detail.textContent = car.detail;

    const summary = describeSetup(this.setup, car.spec);
    this.stats.innerHTML = `
      <div class="car-stat"><span>Puissance</span><i class="bar"><b style="width:${Math.min(100, (summary.powerHp / 900) * 100)}%"></b></i><em>${summary.powerHp} ch</em></div>
      <div class="car-stat"><span>Poids</span><i class="bar"><b style="width:${Math.min(100, (summary.mass / 2200) * 100)}%"></b></i><em>${summary.mass} kg</em></div>
      <div class="car-stat"><span>Rapport</span><i class="bar"><b style="width:${Math.min(100, (summary.ratio / 700) * 100)}%"></b></i><em>${summary.ratio} ch/t</em></div>
      <div class="car-stat"><span>Grip</span><i class="bar"><b style="width:${summary.gripBar * 100}%"></b></i><em>${summary.grip}</em></div>
      <div class="car-stat"><span>Appui</span><i class="bar"><b style="width:${summary.aeroBar * 100}%"></b></i><em>${Math.round(summary.aeroBar * 100)} %</em></div>
    `;
    this.driveLine.textContent = `${summary.drive} · ${summary.steering}`;

    this.drive.disabled = loading;
    this.drive.textContent = loading
      ? 'Chargement…'
      : loaded
        ? 'Conduire celle-ci'
        : `Conduire la ${car.label}`;
    this.pickButton.disabled = loading || loaded;
    this.pickButton.textContent = loaded ? 'Voiture au volant' : 'Mettre au garage';

    for (const [id, card] of this.cards) {
      const current = id === this.selection;
      card.classList.toggle('shown', current);
      card.classList.toggle('selected', id === this.car.id);
      card.classList.toggle('loading', this.loadingCars.has(id));
      card.setAttribute('aria-selected', String(current));
    }
  }

  private reveal(): void {
    this.cards
      .get(this.selection)
      ?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }

  /** Glisser la photo comme un carrousel, sans bloquer le défilement vertical. */
  private bindSwipe(): void {
    this.stage.addEventListener('pointerdown', (event) => {
      if ((event.target as HTMLElement).closest('button')) return;
      this.swipe = { x: event.clientX, y: event.clientY, id: event.pointerId };
    });
    this.stage.addEventListener('pointerup', (event) => {
      if (!this.swipe || event.pointerId !== this.swipe.id) return;
      const dx = event.clientX - this.swipe.x;
      const dy = event.clientY - this.swipe.y;
      this.swipe = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) this.step(dx < 0 ? 1 : -1);
    });
    this.stage.addEventListener('pointercancel', () => {
      this.swipe = null;
    });
  }
}
