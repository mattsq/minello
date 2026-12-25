/** @type {import('next').NextConfig} */
module.exports = {
  poweredByHeader: false,
  // Different for every build, so that browsers replace the saved offline page.
  env: { BUILD_ID: Date.now().toString(36) },
}
