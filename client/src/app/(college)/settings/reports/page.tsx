'use client';

/** Institution → Settings → Report settings: the layout every report in the college follows. */
import { ReportSettingsEditor } from '@/components/reports/settings/ReportSettingsEditor';

export default function ReportSettingsPage() {
  return (
    // Pinned to the window: the outline, the properties and the preview each scroll on their own.
    <div className="flex h-[calc(var(--app-h)-18px)] flex-col max-[900px]:h-[calc(var(--app-h)-48px)]">
      <ReportSettingsEditor />
    </div>
  );
}
