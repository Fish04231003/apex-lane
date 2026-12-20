import { ChatMessage } from '../net/MultiplayerClient';
import { escapeHtml } from '../utils/html';

export type ChatMode = 'hidden' | 'lobby' | 'match';

export interface ChatUICallbacks {
  onSendMessage: (text: string, channel: 'all' | 'team') => void;
  onTypingChange: (typing: boolean, requestRelock: boolean) => void;
}

/**
 * 統一即時聊天視窗（支援多人大廳停駐 + 實戰局內浮動淡出）
 * - 局內按 Enter 立即開始打字，Tab 切換 [全頻] / [隊頻]，Enter 送出並自動鎖回準星，Esc 取消
 * - 所有訊息與暱稱均經 escapeHtml 過濾防 XSS
 */
export class ChatUI {
  private readonly rootEl: HTMLDivElement;
  private readonly headerEl: HTMLDivElement;
  private readonly collapseBtn: HTMLButtonElement;
  private readonly messagesEl: HTMLDivElement;
  private readonly formEl: HTMLFormElement;
  private readonly channelBtn: HTMLButtonElement;
  private readonly inputEl: HTMLInputElement;
  private readonly hintEl: HTMLDivElement;
  private readonly callbacks: ChatUICallbacks;

  private mode: ChatMode = 'hidden';
  private channel: 'all' | 'team' = 'all';
  private typing = false;
  private collapsed = false;
  private messages: ChatMessage[] = [];
  private fadeTimer: number | null = null;
  private unreadCount = 0;

  constructor(container: HTMLElement, callbacks: ChatUICallbacks) {
    this.callbacks = callbacks;

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'chat-widget chat-hidden';
    this.rootEl.innerHTML = `
      <div class="chat-header">
        <span class="chat-title">💬 房間聊天室</span>
        <button type="button" class="chat-collapse-btn" title="收合 / 展開聊天室">收合</button>
      </div>
      <div class="chat-messages"></div>
      <form class="chat-input-row" autocomplete="off">
        <button type="button" class="chat-channel-btn is-all" title="點擊或按 Tab 切換全頻 / 隊頻">全頻</button>
        <input
          type="text"
          class="chat-input"
          placeholder="輸入訊息... (Tab 切換頻道 / Enter 送出)"
          maxlength="120"
        />
        <button type="submit" class="chat-send-btn">送出</button>
      </form>
      <div class="chat-match-hint">按 <kbd>Enter</kbd> 聊天 · <kbd>Tab</kbd> 切換全頻／隊頻</div>
    `;

    this.headerEl = this.rootEl.querySelector('.chat-header')!;
    this.collapseBtn = this.rootEl.querySelector('.chat-collapse-btn')!;
    this.messagesEl = this.rootEl.querySelector('.chat-messages')!;
    this.formEl = this.rootEl.querySelector('.chat-input-row')!;
    this.channelBtn = this.rootEl.querySelector('.chat-channel-btn')!;
    this.inputEl = this.rootEl.querySelector('.chat-input')!;
    this.hintEl = this.rootEl.querySelector('.chat-match-hint')!;

    this.collapseBtn.addEventListener('click', () => {
      this.collapsed = !this.collapsed;
      if (!this.collapsed) this.unreadCount = 0;
      this.syncClasses();
    });

    this.channelBtn.addEventListener('click', () => {
      this.toggleChannel();
      this.inputEl.focus();
    });

    this.formEl.addEventListener('submit', (e) => {
      e.preventDefault();
      this.submitCurrentInput();
    });

    this.inputEl.addEventListener('keydown', (e) => {
      // 避免輸入法組字期間誤觸送出或取消
      if (e.isComposing) return;
      if (e.code === 'Tab') {
        e.preventDefault();
        this.toggleChannel();
      } else if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (this.mode === 'match') {
          this.closeInput(true);
        } else {
          this.inputEl.blur();
        }
      }
    });

    container.appendChild(this.rootEl);
    this.updateChannelButton();
    this.syncClasses();
  }

  public setMode(nextMode: ChatMode): void {
    if (this.mode === nextMode) return;
    if (this.typing && nextMode !== 'match') {
      this.typing = false;
      this.inputEl.blur();
      this.callbacks.onTypingChange(false, false);
    }
    this.mode = nextMode;
    this.collapsed = false;
    this.unreadCount = 0;
    this.clearFadeTimer();
    this.rootEl.classList.remove('is-faded');
    this.syncClasses();
    if (nextMode === 'match') {
      this.scheduleFade();
    }
    this.scrollToBottom();
  }

  public getMode(): ChatMode {
    return this.mode;
  }

  public isTyping(): boolean {
    return this.typing;
  }

  public openInput(preferredChannel?: 'all' | 'team'): void {
    if (this.mode !== 'match') return;
    if (preferredChannel) {
      this.channel = preferredChannel;
      this.updateChannelButton();
    }
    this.typing = true;
    this.clearFadeTimer();
    this.rootEl.classList.remove('is-faded');
    this.syncClasses();
    this.callbacks.onTypingChange(true, false);
    window.setTimeout(() => {
      if (this.typing) {
        this.inputEl.focus();
      }
    }, 10);
    this.scrollToBottom();
  }

  public closeInput(requestRelock: boolean): void {
    if (!this.typing) return;
    this.typing = false;
    this.inputEl.value = '';
    this.inputEl.blur();
    this.syncClasses();
    this.scheduleFade();
    this.callbacks.onTypingChange(false, requestRelock);
  }

  public pushMessage(msg: ChatMessage): void {
    this.messages.push(msg);
    if (this.messages.length > 45) {
      this.messages.shift();
    }
    if (this.mode === 'lobby' && this.collapsed) {
      this.unreadCount += 1;
      this.syncClasses();
    }
    this.renderMessages();
    this.rootEl.classList.remove('is-faded');
    if (this.mode === 'match' && !this.typing) {
      this.scheduleFade();
    }
  }

  public pushSystemNotice(text: string): void {
    this.pushMessage({
      id: `local-sys-${Date.now()}-${Math.random()}`,
      senderId: 'system',
      senderName: '系統',
      senderTeam: null,
      channel: 'system',
      text,
      timestamp: Date.now(),
    });
  }

  public clearMessages(): void {
    this.messages = [];
    this.unreadCount = 0;
    this.messagesEl.innerHTML = '';
    this.syncClasses();
  }

  private toggleChannel(): void {
    this.channel = this.channel === 'all' ? 'team' : 'all';
    this.updateChannelButton();
  }

  private updateChannelButton(): void {
    if (this.channel === 'team') {
      this.channelBtn.textContent = '隊頻';
      this.channelBtn.classList.remove('is-all');
      this.channelBtn.classList.add('is-team');
    } else {
      this.channelBtn.textContent = '全頻';
      this.channelBtn.classList.remove('is-team');
      this.channelBtn.classList.add('is-all');
    }
  }

  private submitCurrentInput(): void {
    const text = this.inputEl.value.trim();
    this.inputEl.value = '';
    if (text) {
      this.callbacks.onSendMessage(text, this.channel);
    }
    if (this.mode === 'match') {
      this.closeInput(true);
    } else {
      this.inputEl.focus();
    }
  }

  private scheduleFade(): void {
    this.clearFadeTimer();
    this.fadeTimer = window.setTimeout(() => {
      if (this.mode === 'match' && !this.typing) {
        this.rootEl.classList.add('is-faded');
      }
    }, 8500);
  }

  private clearFadeTimer(): void {
    if (this.fadeTimer !== null) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  private syncClasses(): void {
    this.rootEl.classList.toggle('chat-hidden', this.mode === 'hidden');
    this.rootEl.classList.toggle('chat-lobby', this.mode === 'lobby');
    this.rootEl.classList.toggle('chat-match', this.mode === 'match');
    this.rootEl.classList.toggle('is-typing', this.typing);
    this.rootEl.classList.toggle('is-collapsed', this.mode === 'lobby' && this.collapsed);

    this.headerEl.style.display = this.mode === 'lobby' ? 'flex' : 'none';
    this.hintEl.style.display = this.mode === 'match' && !this.typing ? 'block' : 'none';
    this.collapseBtn.textContent = this.collapsed
      ? this.unreadCount > 0
        ? `展開 (${this.unreadCount})`
        : '展開'
      : '收合';
  }

  private renderMessages(): void {
    this.messagesEl.innerHTML = this.messages
      .map((m) => {
        if (m.channel === 'system') {
          return `<div class="chat-line is-system"><span class="chat-tag tag-sys">系統</span> <span class="chat-text">${escapeHtml(m.text)}</span></div>`;
        }
        const tagCls = m.channel === 'team' ? 'tag-team' : 'tag-all';
        const tagLabel = m.channel === 'team' ? '隊頻' : '全頻';
        const teamCls = m.senderTeam === 'red' ? 'sender-red' : 'sender-blue';
        return `
          <div class="chat-line">
            <span class="chat-tag ${tagCls}">${tagLabel}</span>
            <span class="chat-sender ${teamCls}">${escapeHtml(m.senderName)}：</span>
            <span class="chat-text">${escapeHtml(m.text)}</span>
          </div>
        `;
      })
      .join('');
    this.scrollToBottom();
  }

  private scrollToBottom(): void {
    this.messagesEl.scrollTop = this.messagesEl.scrollHeight;
  }
}
