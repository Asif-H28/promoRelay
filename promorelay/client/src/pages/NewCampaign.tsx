import { useState } from 'react';
import type { HeaderMedia, Inspection, Mapping, TemplateInfo } from '../api/types';
import { ReviewStep } from '../components/wizard/ReviewStep';
import { TemplateStep } from '../components/wizard/TemplateStep';
import { UploadStep } from '../components/wizard/UploadStep';
import { cx, PageHeader } from '../components/ui';
import { autoMap } from '../lib/render';

const STEPS = ['Upload list', 'Template & variables', 'Preview & send'];

export function NewCampaign() {
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<Inspection | null>(null);
  const [template, setTemplate] = useState<TemplateInfo | undefined>();
  const [mapping, setMapping] = useState<Mapping>({});
  const [headerMedia, setHeaderMedia] = useState<HeaderMedia | null>(null);

  const chooseTemplate = (t: TemplateInfo) => {
    setTemplate(t);
    setMapping(autoMap(t, inspection?.headers ?? [], inspection?.phoneColumn ?? null));
    setHeaderMedia(null);
  };

  const onInspected = (f: File, result: Inspection) => {
    setFile(f);
    setInspection(result);
    // A new file may have different columns.
    if (template) setMapping(autoMap(template, result.headers, result.phoneColumn));
  };

  return (
    <>
      <PageHeader title="New campaign" description="Upload a list, pick an approved template, check the preview and send." />

      <ol className="mb-8 flex flex-wrap gap-2">
        {STEPS.map((label, i) => (
          <li
            key={label}
            className={cx(
              'flex items-center gap-2 rounded-full px-3 py-1.5 text-sm',
              i === step ? 'bg-teal-600/15 text-teal-300 ring-1 ring-teal-700/60' : i < step ? 'text-slate-300' : 'text-slate-500',
            )}
          >
            <span
              className={cx(
                'flex size-5 items-center justify-center rounded-full text-xs font-semibold',
                i === step ? 'bg-teal-600 text-white' : i < step ? 'bg-slate-700 text-slate-200' : 'bg-slate-800 text-slate-500',
              )}
            >
              {i < step ? '✓' : i + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      {step === 0 && <UploadStep file={file} inspection={inspection} onInspected={onInspected} onNext={() => setStep(1)} />}

      {step === 1 && inspection && (
        <TemplateStep
          inspection={inspection}
          template={template}
          onTemplate={chooseTemplate}
          mapping={mapping}
          onMapping={setMapping}
          headerMedia={headerMedia}
          onHeaderMedia={setHeaderMedia}
          onBack={() => setStep(0)}
          onNext={() => setStep(2)}
        />
      )}

      {step === 2 && file && inspection && template && (
        <ReviewStep
          file={file}
          inspection={inspection}
          template={template}
          mapping={mapping}
          headerMedia={headerMedia}
          onBack={() => setStep(1)}
        />
      )}
    </>
  );
}
