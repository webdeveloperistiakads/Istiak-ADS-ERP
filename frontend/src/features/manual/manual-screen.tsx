"use client";

import { ArrowLeft, ArrowUp, BookOpen, Info, Search, SearchX } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { EmptyState } from "@/components/surface/empty-state";
import { GlassCard } from "@/components/surface/glass-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t, type MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types";
import { manualFor, parseInline, searchManual, stepText, type InlinePart, type ManualTopic } from "./logic";
import "./manual.css";

/** How long the closing animation runs before the next page opens (matches manual.css). */
const CLOSE_MS = 420;

function indexPath(panel: UserRole, query = "") {
  const base = `${panel === "admin" ? "/admin" : "/me"}/manual/`;
  return query ? `${base}?${new URLSearchParams({ q: query })}` : base;
}

function topicPath(panel: UserRole, id: string, query = "") {
  const params = new URLSearchParams(query ? { id, q: query } : { id });
  return `${indexPath(panel)}topic/?${params}`;
}

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

const scrollBehavior = (): ScrollBehavior => (reducedMotion() ? "auto" : "smooth");

const rise = (order: number) => ({ "--manual-order": order }) as React.CSSProperties;

/** Lets the current page dissolve before the next one opens. */
function useVanish() {
  const router = useRouter();
  const [closing, setClosing] = React.useState(false);
  const timer = React.useRef<number | undefined>(undefined);
  React.useEffect(() => () => window.clearTimeout(timer.current), []);

  function open(event: React.MouseEvent<HTMLAnchorElement>, href: string) {
    // New-tab clicks and reduced motion keep the plain link behaviour.
    const modified = event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
    if (event.button !== 0 || modified || reducedMotion()) return;
    event.preventDefault();
    if (closing) return;
    setClosing(true);
    timer.current = window.setTimeout(() => router.push(href), CLOSE_MS);
  }

  return { closing, open };
}

type Open = ReturnType<typeof useVanish>["open"];

function Highlight({ text, query }: { text: string; query: string }) {
  const needle = query.trim();
  if (!needle) return text;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.split(new RegExp(`(${escaped})`, "i")).map((piece, index) =>
    index % 2 ? (
      <mark key={index} className="rounded-sm bg-sky/40 text-white">
        {piece}
      </mark>
    ) : (
      piece
    ),
  );
}

function Parts({ parts, query }: { parts: InlinePart[]; query: string }) {
  return parts.map((part, index) => {
    const content = part.children ? (
      <Parts parts={part.children} query={query} />
    ) : (
      <Highlight text={part.value} query={query} />
    );
    if (part.type === "bold")
      return (
        <strong key={index} className="font-semibold text-white">
          {content}
        </strong>
      );
    if (part.type === "italic") return <em key={index}>{content}</em>;
    if (part.type === "code")
      return (
        <code key={index} className="break-words rounded bg-white/10 px-1 py-0.5 text-[13px] text-sky-text">
          {content}
        </code>
      );
    return <React.Fragment key={index}>{content}</React.Fragment>;
  });
}

function Rich({ text, query }: { text: string; query: string }) {
  return <Parts parts={parseInline(text)} query={query} />;
}

const audienceLabel = (audience: string[]): MessageKey =>
  audience.length > 1 ? "manual.everyone" : audience[0] === "admin" ? "manual.admins" : "manual.employees";

interface Section {
  id: string;
  title: string;
  body: React.ReactNode;
}

function sectionsFor(
  topic: ManualTopic,
  topics: ManualTopic[],
  query: string,
  panel: UserRole,
  open: Open,
): Section[] {
  const sections: Section[] = [
    {
      id: "manual-what",
      title: t("manual.what"),
      body: (
        <>
          <p>
            <Rich text={topic.what} query={query} />
          </p>
          {topic.items && (
            <ul className="mt-3 list-disc space-y-2 pl-5">
              {topic.items.map((item) => (
                <li key={item}>
                  <Rich text={item} query={query} />
                </li>
              ))}
            </ul>
          )}
        </>
      ),
    },
    {
      id: "manual-who",
      title: t("manual.who"),
      body: <p>{t(audienceLabel(topic.audience))}</p>,
    },
  ];
  if (topic.steps.length > 0) {
    sections.push({
      id: "manual-how",
      title: t("manual.how"),
      body: (
        <ol className="list-decimal space-y-2 pl-5 marker:font-semibold marker:text-sky-text">
          {topic.steps.map((step) => (
            <li key={stepText(step)} className="pl-1">
              <Rich text={stepText(step)} query={query} />
            </li>
          ))}
        </ol>
      ),
    });
  }
  if (topic.notes.length > 0) {
    sections.push({
      id: "manual-notes",
      title: t("manual.notes"),
      body: topic.notes.map((note) => (
        <div key={note} className="glass-tint flex gap-3 p-4">
          <Info aria-hidden className="mt-0.5 size-[18px] shrink-0 text-sky-text" />
          <p>
            <Rich text={note} query={query} />
          </p>
        </div>
      )),
    });
  }
  const related = topic.related.flatMap((id) => topics.filter((other) => other.id === id));
  if (related.length > 0) {
    sections.push({
      id: "manual-related",
      title: t("manual.related"),
      body: (
        <ul className="flex flex-wrap gap-2">
          {related.map((other) => (
            <li key={other.id}>
              <Link
                href={topicPath(panel, other.id)}
                onClick={(event) => open(event, topicPath(panel, other.id))}
                className="inline-block rounded-full border border-sky/40 bg-sky-soft px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-sky/30"
              >
                {other.title}
              </Link>
            </li>
          ))}
        </ul>
      ),
    });
  }
  return sections;
}

function BackToTop() {
  const [visible, setVisible] = React.useState(false);
  React.useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 300);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  if (!visible) return null;
  return (
    <Button
      variant="secondary"
      size="sm"
      className="fixed bottom-24 right-4 z-20 backdrop-blur-xl lg:bottom-8 lg:right-8"
      onClick={() => window.scrollTo({ top: 0, behavior: scrollBehavior() })}
    >
      <ArrowUp />
      {t("manual.backToTop")}
    </Button>
  );
}

/** The manual's front page: search and one card per topic, grouped like the guide. */
export function ManualScreen({ panel }: { panel: UserRole }) {
  const router = useRouter();
  const initialQuery = useSearchParams().get("q") ?? "";
  const [query, setQuery] = React.useState(initialQuery);
  const { closing, open } = useVanish();

  const available = manualFor(panel);
  const results = searchManual(available, query);
  const total = available.reduce((sum, group) => sum + group.topics.length, 0);
  const cardOrder = results.flatMap((group) => group.topics.map((topic) => topic.id));
  const shown = cardOrder.length;

  // Deep links such as /admin/manual/#attendance open that topic's page.
  React.useEffect(() => {
    const id = window.location.hash.slice(1);
    if (manualFor(panel).some((group) => group.topics.some((topic) => topic.id === id))) {
      router.replace(topicPath(panel, id));
    }
  }, [panel, router]);

  function search(value: string) {
    setQuery(value);
    // Kept in the address so Back returns to the same results.
    window.history.replaceState(null, "", indexPath(panel, value));
  }

  return (
    <>
      <div className={cn("flex flex-col gap-6", closing ? "manual-close" : "manual-open")}>
        <PageHeader
          breadcrumb={t(panel === "admin" ? "manual.breadcrumbAdmin" : "manual.breadcrumbEmployee")}
          title={t("nav.manual")}
          subtitle={t("manual.intro")}
        />

        {total === 0 ? (
          <GlassCard>
            <EmptyState icon={<BookOpen />} title={t("manual.empty")} description={t("manual.emptyBody")} />
          </GlassCard>
        ) : (
          <>
            <Input
              type="search"
              aria-label={t("manual.search")}
              placeholder={t("manual.search")}
              icon={<Search />}
              value={query}
              onChange={(event) => search(event.target.value)}
            />
            <p role="status" className="sr-only">
              {t("manual.resultCount", { count: shown })}
            </p>

            {shown === 0 && (
              <GlassCard>
                <EmptyState
                  icon={<SearchX />}
                  title={t("manual.noResults")}
                  description={t("manual.noResultsBody")}
                  action={
                    <Button variant="secondary" onClick={() => search("")}>
                      {t("manual.clear")}
                    </Button>
                  }
                />
              </GlassCard>
            )}

            {results.map((group) => (
              <section
                key={group.id}
                aria-labelledby={`manual-group-${group.id}`}
                className="manual-section flex flex-col gap-3"
              >
                <h2
                  id={`manual-group-${group.id}`}
                  className="manual-heading w-fit max-w-full text-lg font-extrabold uppercase leading-7 tracking-wide sm:text-xl"
                >
                  <Highlight text={group.title} query={query} />
                </h2>
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {group.topics.map((topic) => {
                    const href = topicPath(panel, topic.id, query.trim());
                    return (
                      <li
                        key={topic.id}
                        className="manual-rise flex"
                        // Capped so cards far down the page do not arrive late.
                        style={rise(Math.min(cardOrder.indexOf(topic.id), 12))}
                      >
                        <Link
                          href={href}
                          onClick={(event) => open(event, href)}
                          className="glass flex w-full flex-col gap-2 p-5 transition-[translate,border-color,box-shadow] duration-300 ease-out hover:-translate-y-1 hover:border-sky/50 hover:shadow-[0_18px_40px_-18px_rgba(71,172,228,0.55)]"
                        >
                          <h3 className="type-card">
                            <Highlight text={topic.title} query={query} />
                          </h3>
                          <p className="type-label line-clamp-3">
                            <Rich text={topic.what} query={query} />
                          </p>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </>
        )}
      </div>
      {/* Outside the animated block: a transformed parent would unpin this fixed button. */}
      <BackToTop />
    </>
  );
}

function TopicPage({ panel, id, query }: { panel: UserRole; id: string; query: string }) {
  const { closing, open } = useVanish();
  const topics = manualFor(panel).flatMap((group) => group.topics);
  const topic = topics.find((item) => item.id === id);
  const back = indexPath(panel, query);
  const sections = topic ? sectionsFor(topic, topics, query, panel, open) : [];

  function goTo(sectionId: string) {
    const section = document.getElementById(sectionId);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView?.({ behavior: scrollBehavior(), block: "start" });
  }

  return (
    <>
      <div className={cn("flex flex-col gap-6", closing ? "manual-close" : "manual-open")}>
        <div>
          <Button asChild variant="secondary" size="sm">
            <Link href={back} onClick={(event) => open(event, back)}>
              <ArrowLeft />
              {t("manual.allTopics")}
            </Link>
          </Button>
        </div>

        {!topic ? (
          <GlassCard>
            <EmptyState
              icon={<SearchX />}
              title={t("manual.notFound")}
              description={t("manual.notFoundBody")}
            />
          </GlassCard>
        ) : (
          <div className="flex min-w-0 flex-col gap-4 xl:flex-row-reverse xl:items-start xl:gap-6">
            <nav
              aria-label={t("manual.onThisPage")}
              className="glass-strong sticky top-16 z-10 p-3 lg:top-20 xl:top-24 xl:w-52 xl:shrink-0"
            >
              <p className="type-eyebrow px-2 pb-1">{t("manual.onThisPage")}</p>
              <ul className="flex gap-1 overflow-x-auto xl:flex-col">
                {sections.map((section) => (
                  <li key={section.id} className="shrink-0">
                    <button
                      type="button"
                      onClick={() => goTo(section.id)}
                      className="w-full rounded-button px-2 py-1.5 text-left text-[13px] font-medium text-body hover:bg-white/5 hover:text-white"
                    >
                      {section.title}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>

            <article className="min-w-0 flex-1">
              <GlassCard className="type-body flex flex-col gap-6">
                <header>
                  <h1 className="type-title">
                    <Highlight text={topic.title} query={query} />
                  </h1>
                  {topic.pages.length > 0 && (
                    <p className="type-label mt-1">
                      <Rich text={topic.pages.map((page) => `\`${page}\``).join(" ")} query={query} />
                    </p>
                  )}
                </header>
                {sections.map((section, index) => (
                  <section
                    key={section.id}
                    id={section.id}
                    tabIndex={-1}
                    aria-labelledby={`${section.id}-title`}
                    className="manual-rise flex scroll-mt-40 flex-col gap-2 xl:scroll-mt-24"
                    style={rise(index + 2)}
                  >
                    <h2 id={`${section.id}-title`} className="type-card">
                      {section.title}
                    </h2>
                    {section.body}
                  </section>
                ))}
              </GlassCard>
            </article>
          </div>
        )}
      </div>
      <BackToTop />
    </>
  );
}

/** One topic on its own page: /admin/manual/topic/?id=attendance */
export function ManualTopicScreen({ panel }: { panel: UserRole }) {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  // Keyed so that every topic starts a fresh opening animation.
  return <TopicPage key={id} panel={panel} id={id} query={params.get("q") ?? ""} />;
}
