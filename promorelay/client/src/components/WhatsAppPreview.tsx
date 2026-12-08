import { Fragment, useState, type ReactNode } from 'react';
import type { TemplateInfo } from '../api/types';
import { buttonUrl, fillText } from '../lib/render';

const TOKEN = /(```[^`]+```|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|\{\{[^}]+\}\})/g;

/** Renders WhatsApp's *bold*, _italic_, ~strike~ and ```mono``` and highlights unfilled {{variables}}. */
function formatWhatsApp(text: string): ReactNode[] {
  return text.split(TOKEN).map((part, i) => {
    if (!part) return null;
    if (part.startsWith('{{')) return <mark key={i} className="rounded bg-amber-200 px-0.5 text-amber-900">{part}</mark>;
    if (part.length > 6 && part.startsWith('```') && part.endsWith('```')) return <code key={i} className="font-mono">{part.slice(3, -3)}</code>;
    const wrap = part.length > 2 ? part[0] : '';
    if (wrap && part.endsWith(wrap)) {
      const inner = part.slice(1, -1);
      if (wrap === '*') return <strong key={i}>{inner}</strong>;
      if (wrap === '_') return <em key={i}>{inner}</em>;
      if (wrap === '~') return <s key={i}>{inner}</s>;
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

const BUTTON_ICONS: Record<string, string> = {
  URL: '↗',
  PHONE_NUMBER: '✆',
  VOICE_CALL: '✆',
  QUICK_REPLY: '↩',
  COPY_CODE: '⧉',
};

/** Falls back to a placeholder when there's no image or it can't load (Meta's sample links expire). */
function HeaderImage({ src }: { src?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed)
    return <div className="flex h-36 items-center justify-center rounded-md bg-slate-200 text-sm text-slate-500">Header image</div>;
  return <img src={src} alt="Header" onError={() => setFailed(true)} className="max-h-56 w-full rounded-md object-cover" />;
}

interface Props {
  template: TemplateInfo;
  values: Record<string, string>;
  mediaUrl?: string;
  mediaName?: string;
}

export function WhatsAppPreview({ template, values, mediaUrl, mediaName }: Props) {
  const { header } = template;
  const imageSrc = mediaUrl ?? header.exampleUrl;
  const time = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false });

  return (
    <div className="rounded-xl bg-[#efeae2] p-4 shadow-inner" style={{ backgroundImage: 'radial-gradient(#d9d2c5 1px, transparent 1px)', backgroundSize: '18px 18px' }}>
      <div className="max-w-[340px] overflow-hidden rounded-lg rounded-tl-none bg-white text-[14.2px] leading-[19px] text-[#111b21] shadow">
        {header.format === 'IMAGE' && (
          <div className="p-1 pb-0">
            <HeaderImage key={imageSrc} src={imageSrc} />
          </div>
        )}
        {header.format === 'VIDEO' && (
          <div className="p-1 pb-0">
            {mediaUrl ? (
              <video src={mediaUrl} className="max-h-56 w-full rounded-md bg-black" muted />
            ) : (
              <div className="flex h-36 items-center justify-center rounded-md bg-slate-800 text-3xl text-white">▶</div>
            )}
          </div>
        )}
        {header.format === 'DOCUMENT' && (
          <div className="m-1 mb-0 flex items-center gap-3 rounded-md bg-slate-100 px-3 py-3">
            <span className="rounded bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">PDF</span>
            <span className="truncate text-sm">{mediaName ?? 'Document'}</span>
          </div>
        )}

        <div className="px-2.5 pt-1.5 pb-1">
          {header.format === 'TEXT' && header.text && (
            <p className="mb-1 font-bold">{formatWhatsApp(fillText(header.text, 'header', values))}</p>
          )}
          <p className="whitespace-pre-wrap break-words">{formatWhatsApp(fillText(template.body, 'body', values))}</p>
          {template.footer && <p className="mt-1 text-[13px] text-[#667781]">{template.footer}</p>}
          <p className="mt-0.5 text-right text-[11px] text-[#667781]">{time}</p>
        </div>

        {template.buttons.map((button) => {
          const url = button.type === 'URL' ? buttonUrl(template, button.index, values) : undefined;
          return (
            <div
              key={button.index}
              title={url ?? button.phoneNumber}
              className="flex items-center justify-center gap-1.5 border-t border-[#e9edef] py-2.5 text-[14px] font-medium text-[#00a5f4]"
            >
              <span aria-hidden="true">{BUTTON_ICONS[button.type] ?? '•'}</span>
              {button.text}
            </div>
          );
        })}
      </div>
    </div>
  );
}
