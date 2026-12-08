import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { AttachmentReviewResult } from '../attachments/contracts';
import type { ChatInput } from '../security/ipc_contracts';
import { attachmentErrorKey, useTranslation } from './i18n';
import Icon from './Icon';

interface Props {
  modelKey: string;
  busy: boolean;
  send: (input: ChatInput) => void | Promise<boolean | void>;
  abort?: () => void;
}

export function ChatComposer({ modelKey, busy, send, abort }: Props) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [review, setReview] = useState<{ key: string; value: AttachmentReviewResult }>();
  const [errors, setErrors] = useState<Array<{ name: string; reason: string }>>([]);
  const [loading, setLoading] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const request = useRef(0);
  const pending = useRef(new Set<string>());
  const submittingFiles = useRef(new Set<string>());
  const loaded = review?.key === modelKey;
  const files = loaded ? review.value.files : [];
  const api = window.electronBrowser;
  const refresh = useCallback(
    async (work?: () => Promise<void>) => {
      const sequence = ++request.current;
      setLoading(true);
      try {
        await work?.();
        if (sequence !== request.current) return;
        const value = (await api?.reviewChatAttachments?.(false)) ?? {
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

  useEffect(() => api?.onChatAttachmentProgress?.(progress => {
    setReview(previous => previous && { ...previous, value:{ ...previous.value, files:previous.value.files.map(file =>
      file.id === progress.id ? {...file,progress} : file) } });
  }), [api]);

  const choose = () =>
    void refresh(async () => {
      if (!api) return;
      const sequence = request.current;
      const selected = await api.selectChatAttachments();
      if (sequence !== request.current) return;
      const issues = selected.success ? selected.errors : [{ name: '', reason: selected.error }];
      setErrors((previous) => [...previous, ...issues]);
    });

  const blocked = !text.trim() || loading || !loaded || (!files.length && errors.length > 0);
  const submit = async () => {
    if (blocked) return;
    const sent = text, ids = files.filter(file => !file.incorporated && !submittingFiles.current.has(file.id)).map(file => file.id);
    const key = JSON.stringify([sent, ids, errors.length]);
    if (pending.current.has(key)) return;
    pending.current.add(key);
    for (const id of ids) submittingFiles.current.add(id);
    setText('');
    try {
      const result = await send(ids.length ? {
        text:sent, requestId:crypto.randomUUID(), attachmentIds:ids,
        ...(errors.length ? {unavailableFiles:true} : {}),
        ...(review?.value.revision ? { attachmentRevision:review.value.revision } : {})
      } : sent);
      let incorporated = ids;
      if (result === false) {
        setText(current => current || sent);
        const stored = await api?.listChatAttachments?.();
        incorporated = ids.filter(id => stored?.some(file => file.id === id && file.incorporated));
      }
      if (incorporated.length) setReview(previous => previous && ({
        ...previous, value: { ...previous.value, files: previous.value.files.map(file =>
          incorporated.includes(file.id) ? { ...file, incorporated: true } : file) }
      }));
    } catch {
      setText(current => current || sent);
    } finally {
      pending.current.delete(key);
      for (const id of ids) submittingFiles.current.delete(id);
    }
  };
  useLayoutEffect(() => {
    const field = textarea.current;
    if (!field) return;
    if (!text) {
      field.style.removeProperty('height');
      return;
    }
    let measuredWidth = -1;
    const resize = () => {
      const width = field.offsetWidth;
      if (!width || width === measuredWidth) return;
      measuredWidth = width;
      field.style.height = '28px';
      field.style.height = Math.min(field.scrollHeight, 120) + 'px';
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(field);
    return () => observer.disconnect();
  }, [text]);

  return (
    <>
      {(files.length > 0 || errors.length > 0) && (
        <section className="chat-attachments" aria-label={t('attach.files')}>
          {files.length > 0 && <small>{t(review?.value.retention === 'session' ? 'attach.volatile' : 'attach.retention')}</small>}
          <ul>
            {files.map((file) => (
              <li key={file.id}>
                <div>
                  <strong title={review?.value.destination}>{file.name}</strong> <small>{file.kind.toUpperCase()}</small>
                  <span role="status">
                    {t(file.progress ? `attach.${file.progress.stage}` : 'attach.ready')}
                    {file.progress?.mode && ' · ' + t(file.progress.mode === 'visual' ? 'attach.pixels' : 'attach.text')}
                    {file.progress?.reader && ' · ' + file.progress.reader}
                    {file.progress?.detail && ' · ' + file.progress.detail}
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
                    void refresh(async () => {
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
