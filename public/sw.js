// Shows the /offline page when a page cannot be reached. That page then shows the boards
// that lib/savedBoards.ts keeps on the device. Everything else goes to the network as usual.
//
// Each build registers this file under a new address (see components/Offline/ServiceWorker.tsx),
// so each build installs its own copy of the page and of the files that the page needs.

const CACHE = `offline-${new URL(self.location.href).searchParams.get('build')}`
const PAGE = '/offline'

async function install() {
  const response = await fetch(PAGE, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Could not load ${PAGE}: ${response.status}`)
  const html = await response.clone().text()
  const files = new Set(html.match(/\/_next\/static\/[^"'\\\s<>)]+/g))

  const cache = await caches.open(CACHE)
  await cache.addAll([...files])
  await cache.put(PAGE, response)
  await self.skipWaiting()
}

async function removeOldBuilds() {
  const names = await caches.keys()
  await Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name)))
}

async function openPage(request) {
  try {
    return await fetch(request)
  } catch (error) {
    // The address stays the same, so reloading works once the connection is back.
    const page = await caches.match(PAGE)
    if (page) return page
    throw error
  }
}

self.addEventListener('install', (event) => event.waitUntil(install()))
self.addEventListener('activate', (event) => event.waitUntil(removeOldBuilds()))

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(openPage(request))
  } else if (url.pathname.startsWith('/_next/static/')) {
    // These files never change under the same name, so a saved one is always right.
    event.respondWith(caches.match(request).then((saved) => saved ?? fetch(request)))
  }
})
