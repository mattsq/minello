import { splitLinks } from '@/lib/links'

export function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  )
}

/** Text whose web addresses can be tapped. */
export default function LinkedText({ text }: { text: string }) {
  return splitLinks(text).map((part, index) =>
    part.href ? (
      <ExternalLink key={index} href={part.href}>
        {part.text}
      </ExternalLink>
    ) : (
      part.text
    )
  )
}
