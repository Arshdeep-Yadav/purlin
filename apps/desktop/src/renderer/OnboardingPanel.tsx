import {
  onboardingStatus,
  TRUST_SIGNALS,
  type OnboardingMode,
  type OnboardingRecords,
} from './onboarding';

/** A first-run checklist driven by real records. No modal, no stored step flags. */
export function OnboardingPanel({ records, mode, onAction, onDismiss }: {
  records: OnboardingRecords;
  mode: OnboardingMode;
  onAction: (stepId: string) => void;
  onDismiss: () => void;
}) {
  const status = onboardingStatus(records, mode);
  if (status.complete) return null;
  const next = status.steps.find((step) => !step.done);

  return (
    <section className="onboarding-panel" data-purlin-id="onboarding-panel" aria-labelledby="onboarding-heading">
      <div className="onboarding-head">
        <div>
          <h2 id="onboarding-heading">Get your first win</h2>
          <p className="muted">Four small steps. Everything you create stays in this workspace.</p>
        </div>
        <button className="ghost" data-purlin-id="onboarding-skip" onClick={onDismiss}>Skip setup</button>
      </div>
      <ol className="onboarding-steps">
        {status.steps.map((step, index) => (
          <li key={step.id} className={step.done ? 'done' : step.id === status.nextStep ? 'next' : ''}>
            <span className="onboarding-index" aria-hidden="true">{step.done ? '✓' : index + 1}</span>
            <span className="onboarding-label">{step.label}</span>
            {step.id === status.nextStep && (
              <button
                className="onboarding-cta"
                data-purlin-id={`onboarding-action-${step.id}`}
                onClick={() => onAction(step.id)}
              >{step.action}</button>
            )}
          </li>
        ))}
      </ol>
      {next && <p className="onboarding-hint">{next.copy}</p>}
      <ul className="onboarding-trust">
        {TRUST_SIGNALS.map((signal) => (
          <li key={signal.id} data-purlin-id={signal.id}>{signal.copy}</li>
        ))}
      </ul>
    </section>
  );
}
