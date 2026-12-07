import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { AttachmentReviewResult } from '../attachments/contracts';
import type { ChatInput } from '../security/ipc_contracts';
import { attachmentErrorKey, useTranslation } from './i18n';
import Icon from './Icon';

interface Props {
  modelKey: string;
  busy: boolean;
  send: (input: ChatInput) => void | Promise<boolean | void>;
  abort?: () => void;
  settings?: () => void;
}

export function ChatComposer({ modelKey, busy, send, abort, settings }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [review, setReview] = useState<{ key: string; value: AttachmentReviewResult }>();
  const [errors, setErrors] = useState<Array<{ name: string; reason: string }>>([]);
  const [loading, setLoading] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const request = useRef(0);
  const sendingFiles = useRef(false);
  const loaded = review?.key === modelKey;
  const files = loaded ? review.value.files : [];
  const updatingModel = Boolean(
    files.length && review?.value.configurationKey && review.value.configurationKey !== modelKey
  );
  const api = window.electronBrowser;
  const refresh = useCallback(
    async (verify = false, work?: () => Promise<void>) => {
      const sequence = ++request.current;
      setLoading(true);
      try {
        await work?.();
        if (sequence !== request.current) return;
        const value = (await api?.reviewChatAttachments?.(verify)) ?? {
          files: [],
          model: '',
          destination: ''
        };
        if (sequence === request.current) setReview({ key: modelKey, value });
      } catch {
        if (sequence === request.current) {
          setReview(undefined);
          setErrors([{ name: '', reason: 'CAPABILITY_UNAVAILABLE' }]);
        }
      } finally {
        if (sequence === request.current) setLoading(false);
      }
    },
    [api, modelKey]
  );
  useEffect(() => {
    void refresh();
    return () => {
      request.current++;
    };
  }, [refresh]);

  useEffect(() => {
    if (!updatingModel || loading) return;
    const timer = window.setTimeout(() => void refresh(), 600);
    return () => window.clearTimeout(timer);
  }, [updatingModel, loading, refresh]);

  const expiry = Math.min(...files.flatMap((file) => (file.validUntil ? [file.validUntil] : [])));
  useEffect(() => {
    if (!Number.isFinite(expiry)) return;
    const timeout = window.setTimeout(() => void refresh(), Math.max(1, expiry - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [expiry, refresh]);

  const choose = () =>
    void refresh(false, async () => {
      if (!api) return;
      const sequence = request.current;
      const selected = await api.selectChatAttachments();
      if (sequence !== request.current) return;
      const issues = selected.success ? selected.errors : [{ name: '', reason: selected.error }];
      setErrors((previous) => [...previous, ...issues]);
    });

  const blocked =
    !text.trim() ||
    updatingModel ||
    loading ||
    !loaded ||
    errors.length > 0 ||
    files.some((file) => file.state !== 'verified') ||
    (busy && files.length > 0);
  const submit = async () => {
    if (blocked || sendingFiles.current) return;
    const sent = text;
    if (files.length) {
      sendingFiles.current = true;
      try {
        if (
          (await send({
            text: sent,
            attachmentIds: files.map((file) => file.id),
            ...(review?.value.revision ? { attachmentRevision: review.value.revision } : {})
          })) === false
        )
          return;
      } finally {
        sendingFiles.current = false;
      }
    } else {
      void send(sent);
    }
    setText((current) => (current === sent ? '' : current));
  };
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(Math.max(el.scrollHeight, 28), 120) + 'px';
  }, [text]);

  return (
    <>
      {(files.length > 0 || errors.length > 0) && (
        <section className="chat-attachments" aria-label={t('attach.files')}>
          {files.length > 0 && <small>{review?.value.destination}</small>}
          <ul>
            {files.map((file) => (
              <li key={file.id}>
                <div>
                  <strong>{file.name}</strong> <small>{file.kind.toUpperCase()}</small>
                  {file.kind === 'pdf' ? (
                    <select
                      aria-label={t('attach.mode') + ' ' + file.name}
                      value={file.mode}
                      disabled={loading}
                      onChange={(event) => {
                        const mode = event.target.value === 'text' ? 'text' : 'visual';
                        void refresh(false, async () => {
                          await api?.setAttachmentPdfMode(file.id, mode);
                        });
                      }}
                    >
                      <option value="text" disabled={!file.pdf?.hasText}>
                        {t('attach.extracted')}
                      </option>
                      <option value="visual">{t('attach.pages')}</option>
                    </select>
                  ) : (
                    <small> · {t(file.mode === 'text' ? 'attach.text' : 'attach.pixels')}</small>
                  )}
                  <span role="status">
                    {t(`attach.${updatingModel ? 'unverified' : file.state}`)}
                    {file.reason && file.state === 'unknown'
                      ? ' · ' + t(attachmentErrorKey(file.reason))
                      : ''}
                  </span>
                  {file.pdf && file.pdf.readablePages < file.pdf.pageCount && (
                    <small>
                      {file.pdf.readablePages}/{file.pdf.pageCount} {t('attach.pageCount')}
                    </small>
                  )}
                </div>
                <button
                  type="button"
                  className="btn"
                  aria-label={t('attach.remove') + ' ' + file.name}
                  onClick={() =>
                    void refresh(false, async () => {
                      await api?.removeChatAttachment(file.id);
                    })
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
          {errors.map((error, i) => (
            <div className="attachment-error" key={i}>
              <span role="alert">
                {error.name} {t(attachmentErrorKey(error.reason))}
              </span>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setErrors((previous) => previous.filter((_, index) => index !== i));
                  if (!loaded) void refresh();
                }}
              >
                {t('attach.dismiss')}
              </button>
            </div>
          ))}
          {files.length > 0 && (
            <div className="attachment-actions">
              <button
                type="button"
                className="btn"
                disabled={loading || updatingModel}
                onClick={() => void refresh(true)}
              >
                {t('attach.verify')}
              </button>
              <button type="button" className="btn" onClick={settings}>
                {t('attach.changeModel')}
              </button>
            </div>
          )}
        </section>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="agent-input-box"
      >
        <button
          type="button"
          className="btn btn-icon"
          title={t('attach.add')}
          aria-label={t('attach.add')}
          disabled={loading || !api?.selectChatAttachments}
          onClick={choose}
        >
          <Icon name="plus" size={14} />
        </button>
        <textarea
          ref={textarea}
          value={text}
          rows={1}
          aria-label={t('chat.input.placeholder')}
          placeholder={busy ? t('chat.guide.placeholder') : t('chat.input.placeholder')}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }}
        />
        <button
          type="submit"
          className="btn btn-primary btn-icon"
          disabled={blocked}
          title={t(busy ? 'chat.guide.send' : 'chat.send')}
          aria-label={t(busy ? 'chat.guide.send' : 'chat.send')}
        >
          <Icon name="send" size={12} />
        </button>
        {busy && (
          <button
            type="button"
            className="btn btn-abort btn-icon"
            onClick={abort}
            title={t('chat.abort.button')}
            aria-label={t('chat.abort.button')}
          >
            ■
          </button>
        )}
      </form>
    </>
  );
}
