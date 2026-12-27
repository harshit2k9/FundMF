import { APK_SIZE_LABEL, APK_URL } from '../lib/firebase';

/**
 * Direct APK download. By default this points at the APK asset on the GitHub
 * Releases "latest" release; `VITE_APK_URL` can override the link.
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
