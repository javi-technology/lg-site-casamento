import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  Injector,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { INVITATION } from '../invitation';
import { buildWhatsAppUrl } from '../links';
import { SITE_CONFIG } from '../site-config.model';
import { SiteFlags } from '../site-flags';
import { NOW } from './clock';
import { isRsvpOpen } from './deadline';
import { formatCpf, parseDocument, stripDocument } from './document';
import { MESSAGES } from './messages';
import { hasFirstAndLastName, firstName } from './name';
import { RsvpApi, type FieldErrors, type SubmitPayload } from './rsvp-api';
import { RsvpSessionStore } from './rsvp-session';

type View = 'loading' | 'form' | 'done' | 'expired' | 'closed';
type Choice = 'sim' | 'nao' | null;
type Field = 'name' | 'attending' | 'document';
type Errors = Partial<Record<Field, string>>;

interface Answer {
  name: string;
  attending: boolean;
  updated: boolean;
}

@Component({
  selector: 'app-rsvp-page',
  imports: [RouterLink],
  templateUrl: './rsvp-page.html',
  styleUrl: './rsvp-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RsvpPage {
  private readonly api = inject(RsvpApi);
  private readonly session = inject(RsvpSessionStore);
  private readonly now = inject(NOW);
  private readonly injector = inject(Injector);
  private readonly config = inject(SITE_CONFIG);

  protected readonly whatsappUrl = buildWhatsAppUrl(
    this.config.whatsappNumber,
    this.config.whatsappMessage,
  );
  protected readonly mapUrl = this.config.mapUrl;
  /** Atalhos para a lista de presentes só com a flag ligada (#20), já resolvida no bootstrap. */
  protected readonly giftsEnabled = inject(SiteFlags).giftsEnabled;
  protected readonly venue = INVITATION.venue;
  protected readonly messages = MESSAGES;

  protected readonly view = signal<View>('loading');
  protected readonly name = signal('');
  protected readonly choice = signal<Choice>(null);
  /** O documento fica só aqui, na memória da tela; nunca em storage ou cookie. */
  protected readonly documentValue = signal('');
  protected readonly errors = signal<Errors>({});
  protected readonly submitting = signal(false);
  /** Aviso de falha de envio do formulário, num role="alert". */
  protected readonly formAlert = signal<string | null>(null);
  protected readonly announcement = signal('');
  /** Formulário aberto por "Alterar minha resposta": envia o token da sessão. */
  protected readonly editing = signal(false);
  protected readonly closedAfterSubmit = signal(false);
  protected readonly answer = signal<Answer | null>(null);

  protected readonly firstName = computed(() => firstName(this.answer()?.name ?? ''));
  protected readonly showDocumentReset = computed(
    () => this.editing() && this.answer()?.attending === true && this.choice() === 'sim',
  );

  private readonly title = viewChild<ElementRef<HTMLElement>>('title');
  private readonly nameField = viewChild<ElementRef<HTMLInputElement>>('nameField');
  private readonly firstRadio = viewChild<ElementRef<HTMLInputElement>>('firstRadio');
  private readonly documentField = viewChild<ElementRef<HTMLInputElement>>('documentField');
  private readonly honeypot = viewChild<ElementRef<HTMLInputElement>>('honeypot');
  private readonly privacy = viewChild<ElementRef<HTMLDetailsElement>>('privacy');
  private readonly privacySummary = viewChild<ElementRef<HTMLElement>>('privacySummary');

  constructor() {
    if (!isRsvpOpen(this.now())) {
      this.view.set('closed');
      return;
    }
    const token = this.session.token();
    if (token === null) {
      this.view.set('form');
      return;
    }
    void this.restore(token);
  }

  protected errorFor(field: Field): string | undefined {
    return this.errors()[field];
  }

  protected describedBy(...ids: (string | false | null | undefined)[]): string | null {
    const list = ids.filter((id): id is string => typeof id === 'string' && id !== '');
    return list.length > 0 ? list.join(' ') : null;
  }

  protected onName(value: string): void {
    this.name.set(value);
    this.clearError('name');
  }

  protected onChoice(value: 'sim' | 'nao'): void {
    if (this.choice() === value) {
      return;
    }
    this.choice.set(value);
    this.clearError('attending');
    this.announcement.set(value === 'sim' ? MESSAGES.revealDocument : MESSAGES.hideDocument);
  }

  protected onDocument(value: string): void {
    this.documentValue.set(value);
    this.clearError('document');
  }

  /** Ao sair: limpa pontos, traços e espaços; CPF válido sai formatado. */
  protected onDocumentBlur(): void {
    const raw = this.documentValue();
    if (raw.trim() === '') {
      return;
    }
    const parsed = parseDocument(raw);
    if (parsed.ok) {
      this.documentValue.set(parsed.type === 'cpf' ? formatCpf(parsed.value) : parsed.value);
    } else {
      this.documentValue.set(stripDocument(raw));
      this.setErrors({ document: MESSAGES.document[parsed.error] });
    }
  }

  protected goToPrivacy(event: Event): void {
    event.preventDefault();
    const details = this.privacy()?.nativeElement;
    if (details) {
      details.open = true;
    }
    this.privacySummary()?.nativeElement.focus();
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.submitting()) {
      return;
    }
    this.formAlert.set(null);
    const errors = this.validate();
    if (Object.keys(errors).length > 0) {
      this.setErrors(errors);
      this.focusFirstInvalid(errors);
      return;
    }

    const attending = this.choice() === 'sim';
    const payload: SubmitPayload = {
      name: this.name().trim().replace(/\s+/g, ' '),
      attending,
      website: this.honeypot()?.nativeElement.value ?? '',
    };
    if (attending) {
      payload.document = stripDocument(this.documentValue());
    }
    const token = this.editing() ? this.session.token() : null;
    if (token !== null) {
      payload.editToken = token;
    }

    this.submitting.set(true);
    const outcome = await this.api.submit(payload);
    this.submitting.set(false);

    switch (outcome.kind) {
      case 'ok':
        this.session.save(outcome.editToken);
        this.showAnswer({
          name: outcome.name,
          attending: outcome.attending,
          updated: outcome.updated,
        });
        break;
      case 'invalid': {
        const serverErrors = this.messagesFor(outcome.fields);
        this.setErrors(serverErrors);
        this.focusFirstInvalid(serverErrors);
        break;
      }
      case 'duplicate-name':
        this.setErrors({ name: MESSAGES.name.duplicate });
        this.focusFirstInvalid({ name: MESSAGES.name.duplicate });
        break;
      case 'deadline':
        this.closedAfterSubmit.set(true);
        this.view.set('closed');
        this.focusTitle();
        break;
      case 'network':
        this.formAlert.set(MESSAGES.network);
        break;
      case 'session-expired':
        // O token não vale mais: limpa, descarta o que foi digitado e troca o formulário por um
        // cartão que leva ao WhatsApp ou a responder por outra pessoa.
        this.session.clear();
        this.resetForm();
        this.editing.set(false);
        this.view.set('expired');
        this.focusTitle();
        break;
    }
  }

  protected edit(): void {
    const answer = this.answer();
    this.resetForm();
    if (answer) {
      this.name.set(answer.name);
      this.choice.set(answer.attending ? 'sim' : 'nao');
    }
    this.editing.set(true);
    this.view.set('form');
    this.focusTitle();
  }

  /** Volta ao cartão da resposta enviada, sem mudar nada. */
  protected cancelEdit(): void {
    this.resetForm();
    this.editing.set(false);
    this.view.set('done');
    this.focusTitle();
  }

  protected answerForSomeoneElse(): void {
    this.resetForm();
    this.editing.set(false);
    this.view.set('form');
    this.focusTitle();
  }

  private async restore(token: string): Promise<void> {
    const outcome = await this.api.session(token);
    if (outcome.kind === 'ok') {
      this.answer.set({ name: outcome.name, attending: outcome.attending, updated: false });
      this.view.set('done');
      return;
    }
    if (outcome.kind === 'not-found') {
      this.session.clear();
    }
    this.view.set('form');
  }

  private showAnswer(answer: Answer): void {
    // O documento não fica na memória da tela depois do envio.
    this.documentValue.set('');
    this.answer.set(answer);
    this.editing.set(false);
    this.view.set('done');
    this.focusTitle();
  }

  private resetForm(): void {
    this.name.set('');
    this.choice.set(null);
    this.documentValue.set('');
    this.errors.set({});
    this.formAlert.set(null);
    this.announcement.set('');
  }

  private validate(): Errors {
    const errors: Errors = {};
    const name = this.name().trim();
    if (name === '') {
      errors.name = MESSAGES.name.missing;
    } else if (!hasFirstAndLastName(name)) {
      errors.name = MESSAGES.name['first-last'];
    }
    if (this.choice() === null) {
      errors.attending = MESSAGES.attending.missing;
    }
    if (this.choice() === 'sim') {
      const parsed = parseDocument(this.documentValue());
      if (!parsed.ok) {
        errors.document = MESSAGES.document[parsed.error];
      }
    }
    return errors;
  }

  private messagesFor(fields: FieldErrors): Errors {
    const errors: Errors = {};
    if (fields.name) {
      errors.name = MESSAGES.name[fields.name];
    }
    if (fields.attending) {
      errors.attending = MESSAGES.attending.missing;
    }
    if (fields.document) {
      errors.document = MESSAGES.document[fields.document];
    }
    return errors;
  }

  private setErrors(errors: Errors): void {
    this.errors.update((current) => ({ ...current, ...errors }));
  }

  private clearError(field: Field): void {
    if (this.errors()[field] !== undefined) {
      this.errors.update((current) => {
        const next = { ...current };
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete next[field];
        return next;
      });
    }
  }

  private focusFirstInvalid(errors: Errors): void {
    const target = errors.name
      ? this.nameField
      : errors.attending
        ? this.firstRadio
        : this.documentField;
    afterNextRender(() => target()?.nativeElement.focus(), { injector: this.injector });
  }

  private focusTitle(): void {
    afterNextRender(() => this.title()?.nativeElement.focus(), { injector: this.injector });
  }
}
