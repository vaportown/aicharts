const LINKS = [
  ["/models", "Models"],
  ["/models/local", "Local coding"],
  ["/compare", "Compare"],
  ["/effort", "Effort"],
  ["/subscriptions", "Subscriptions"],
  ["/calculator", "Cost calculators"],
  ["/agents", "Coding agents"],
  ["/blog", "Blog"],
  ["/changelog", "Changelog"],
  ["/api", "API"],
  ["https://github.com/vaportown/aicharts", "GitHub"],
] as const;

/** The shared Vapor product footer. */
export function SiteFooter() {
  return (
    <footer aria-label="Site" className="aicharts-footer">
      <div className="aicharts-footer__inner">
        <nav aria-label="aicharts" className="aicharts-footer__links">
          {LINKS.map(([href, label]) => (
            <a key={href} href={href}>
              {label}
            </a>
          ))}
        </nav>
        <div className="aicharts-footer__end">
          <a href="/blog#privacy">Your Privacy Choices</a>
          <a className="aicharts-footer__wordmark" href="https://vapor.town">
            Vapor
          </a>
        </div>
      </div>
    </footer>
  );
}
