import { HERO_CONFIGS, HERO_ORDER, HeroId } from '../game/types/HeroTypes';

/**
 * 五大職業開局選角介面（鷹眼／鐵壁／星語／影刃／晨光）
 */
export class HeroSelectUI {
  private readonly rootEl: HTMLDivElement;
  private selectedId: HeroId = 'hawkeye';
  private readonly cards = new Map<HeroId, HTMLDivElement>();
  private visible = true;

  constructor(
    container: HTMLElement,
    initialHero: HeroId,
    onConfirm: (heroId: HeroId) => void
  ) {
    this.selectedId = initialHero;
    this.rootEl = document.createElement('div');
    this.rootEl.className = 'hero-select-backdrop';

    const panel = document.createElement('div');
    panel.className = 'hero-select-panel hero-select-panel-5';

    const header = document.createElement('div');
    header.className = 'hero-select-header';
    header.innerHTML = `
      <div class="p1-badge">5v5 三路推塔 · 全程第一人稱 MOBA</div>
      <h1>鎖定你的出戰英雄</h1>
      <p>選定英雄後即正式鎖定進入 5v5 對局（對局中不可中途更換角色），其餘 4 名隊友與 5 名對手由全職業 AI 補齊！</p>
    `;
    panel.appendChild(header);

    const grid = document.createElement('div');
    grid.className = 'hero-cards-grid hero-cards-grid-5';

    HERO_ORDER.forEach((id, idx) => {
      const cfg = HERO_CONFIGS[id];
      const card = document.createElement('div');
      card.className = `hero-card ${id === this.selectedId ? 'selected' : ''}`;
      card.style.setProperty('--hero-accent', cfg.accentColor);

      const resourceLabel = cfg.maxAmmo
        ? `彈匣 ${cfg.maxAmmo}`
        : cfg.maxShield
          ? `能量盾 ${cfg.maxShield}`
          : id === 'shadowblade'
            ? '高機動潛行'
            : id === 'dawnlight'
              ? '攻補雙效'
              : '地板控場';

      card.innerHTML = `
        <div class="hero-card-top">
          <span class="hero-hotkey">[${idx + 1}]</span>
          <span class="hero-role-tag">${cfg.roleTag}</span>
        </div>
        <div class="hero-name">${cfg.name}</div>
        <div class="hero-role">${cfg.role}</div>
        <div class="hero-stats">
          <span>HP ${cfg.maxHp}</span>
          <span>${resourceLabel}</span>
        </div>
        <div class="hero-skills-list">
          <div><span class="sk-key">${cfg.skills.primary.key}</span><strong>${cfg.skills.primary.name}</strong>：${cfg.skills.primary.description}</div>
          <div><span class="sk-key">${cfg.skills.secondary.key}</span><strong>${cfg.skills.secondary.name}</strong>：${cfg.skills.secondary.description}</div>
          <div><span class="sk-key">${cfg.skills.skillQ.key}</span><strong>${cfg.skills.skillQ.name}</strong>：${cfg.skills.skillQ.description}</div>
          <div><span class="sk-key">${cfg.skills.skillE.key}</span><strong>${cfg.skills.skillE.name}</strong>：${cfg.skills.skillE.description}</div>
        </div>
      `;

      card.addEventListener('click', () => {
        this.setSelected(id);
      });
      card.addEventListener('dblclick', () => {
        this.setSelected(id);
        this.hide();
        onConfirm(this.selectedId);
      });

      this.cards.set(id, card);
      grid.appendChild(card);
    });

    panel.appendChild(grid);

    const footer = document.createElement('div');
    footer.className = 'hero-select-footer';
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = 'hero-confirm-btn';
    confirmBtn.textContent = '鎖定英雄並進入第一人稱戰場';
    confirmBtn.addEventListener('click', () => {
      confirmBtn.blur();
      this.hide();
      onConfirm(this.selectedId);
    });
    footer.appendChild(confirmBtn);
    panel.appendChild(footer);

    this.rootEl.appendChild(panel);
    container.appendChild(this.rootEl);
  }

  public setSelected(id: HeroId): void {
    this.selectedId = id;
    for (const [cardId, el] of this.cards) {
      el.classList.toggle('selected', cardId === id);
    }
  }

  public show(currentHero: HeroId): void {
    this.setSelected(currentHero);
    this.visible = true;
    this.rootEl.classList.remove('hidden');
  }

  public hide(): void {
    this.visible = false;
    this.rootEl.classList.add('hidden');
  }

  public isVisible(): boolean {
    return this.visible;
  }
}
