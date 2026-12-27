import { APK_SIZE_LABEL, APK_URL } from '../lib/firebase';

/**
 * Direct APK download. `VITE_APK_URL` points at wherever the binary is hosted;
 * by default the site serves it from /fundmf-release.apk.
 */
export function DownloadApkButton({
  className = 'btn btn-outline btn-sm',
  label = 'Download APK',
}: {
  className?: string;
  label?: string;
}) {
  return (
    <a
      className={className}
      href={APK_URL}
      download="fundmf-release.apk"
      rel="noopener"
      aria-label={`Download the Fundmf Android APK (${APK_SIZE_LABEL})`}
    >
      <span aria-hidden="true">↓</span> {label}
    </a>
  );
}
