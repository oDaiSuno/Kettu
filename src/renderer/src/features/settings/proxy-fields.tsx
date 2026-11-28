import { useId, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SetInput } from './controls'
import type { ProxyDraft } from './proxy-draft'

const composing = (event: KeyboardEvent<HTMLInputElement>): boolean =>
  event.nativeEvent.isComposing || event.keyCode === 229

/**
 * The two fields a proxy is typed in, which Settings › Advanced and each agent's own row share.
 * The fields hold what is typed and report every change; the caller decides what becomes a
 * setting, so an unfinished URL never replaces a working one.
 */
export function ProxyFields({
  draft,
  invalid,
  note,
  autoFocus = false,
  onChange,
  onCommit,
  onBlur,
}: {
  draft: ProxyDraft
  invalid: boolean
  note: ReactNode
  autoFocus?: boolean
  onChange: (next: ProxyDraft) => void
  onCommit: () => void
  onBlur: () => void
}): ReactNode {
  const { t } = useTranslation('settings')
  const noteId = useId()
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !composing(event)) onCommit()
  }
  return (
    <div className="k-subrows ui-ss-rise">
      <label className="k-subrow">
        <span className="ui-sg-label">
          <b>{t('advanced.proxy.url')}</b>
        </span>
        <SetInput
          autoFocus={autoFocus}
          value={draft.url}
          placeholder="http://proxy.example.com:8080"
          spellCheck={false}
          aria-invalid={invalid || undefined}
          aria-describedby={note ? noteId : undefined}
          onChange={(event) => onChange({ ...draft, url: event.target.value })}
          onBlur={onBlur}
          onKeyDown={key}
          className="k-input--wide"
        />
      </label>
      <label className="k-subrow">
        <span className="ui-sg-label">
          <b>{t('advanced.proxy.noProxyFor')}</b>
        </span>
        <SetInput
          value={draft.noProxy}
          placeholder="localhost, 127.0.0.1, .internal"
          spellCheck={false}
          onChange={(event) => onChange({ ...draft, noProxy: event.target.value })}
          onBlur={onBlur}
          onKeyDown={key}
          className="k-input--wide"
        />
      </label>
      {/* Mounted while the fields show, so a screen reader hears each change of its text. */}
      <p id={noteId} role="status" className="k-subnote" data-invalid={invalid || undefined}>
        {note}
      </p>
    </div>
  )
}
