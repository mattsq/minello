import OfflinePage from '@/components/Offline/OfflinePage'

/** Kept on the device by public/sw.js, and shown in place of any page that cannot be reached. */
export default function Offline() {
  return <OfflinePage />
}
