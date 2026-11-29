"use client";

import { ArrowUp, BookOpen, Info, Search, SearchX } from "lucide-react";
import * as React from "react";
import { PageHeader } from "@/components/shell/app-shell";
import { EmptyState } from "@/components/surface/empty-state";
import { GlassCard } from "@/components/surface/glass-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { t, type MessageKey } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/types";
import {
  manualFor,
  parseInline,
  searchManual,
  stepText,
  type InlinePart,
  type ManualGroup,
  type ManualTopic,
} from "./logic";

function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const readHash = () => window.location.hash.slice(1);

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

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
  onRelated: () => void,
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
              <a
                href={`#${other.id}`}
                onClick={onRelated}
                className="inline-block rounded-full border border-sky/40 bg-sky-soft px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-sky/30"
              >
                {other.title}
              </a>
            </li>
          ))}
        </ul>
      ),
    });
  }
  return sections;
}

function TopicList({
  groups,
  selectedId,
  query,
}: {
  groups: ManualGroup[];
  selectedId?: string;
  query: string;
}) {
  return (
    <nav aria-label={t("manual.topics")} className="flex flex-col gap-1">
      {groups.map((group) => (
        <div key={group.id} className="flex flex-col gap-1">
          <p className="type-eyebrow px-3 pb-1 pt-3">
            <Highlight text={group.title} query={query} />
          </p>
          {group.topics.map((topic) => (
            <a
              key={topic.id}
              href={`#${topic.id}`}
              aria-current={topic.id === selectedId ? "true" : undefined}
              className={cn(
                "rounded-button border px-3 py-2 text-sm font-medium transition-colors",
                topic.id === selectedId
                  ? "border-sky/40 bg-sky-soft text-white"
                  : "border-transparent text-body hover:bg-white/5 hover:text-white",
              )}
            >
              <Highlight text={topic.title} query={query} />
            </a>
          ))}
        </div>
      ))}
    </nav>
  );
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

export function ManualScreen({ panel }: { panel: UserRole }) {
  const [query, setQuery] = React.useState("");
  const hash = React.useSyncExternalStore(subscribeToHash, readHash, () => "");
  const articleRef = React.useRef<HTMLElement>(null);

  const available = manualFor(panel);
  const results = searchManual(available, query);
  const found = results.flatMap((group) => group.topics);
  const topic = found.find((item) => item.id === hash) ?? found[0];
  const allTopics = available.flatMap((group) => group.topics);

  // A chosen or deep-linked topic is brought into view (the list sits above it on phones).
  React.useEffect(() => {
    if (hash) articleRef.current?.scrollIntoView?.({ behavior: scrollBehavior(), block: "start" });
  }, [hash]);

  const sections = topic ? sectionsFor(topic, allTopics, query, () => setQuery("")) : [];

  function goTo(id: string) {
    const section = document.getElementById(id);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView?.({ behavior: scrollBehavior(), block: "start" });
  }

  return (
    <>
      <PageHeader
        breadcrumb={t(panel === "admin" ? "manual.breadcrumbAdmin" : "manual.breadcrumbEmployee")}
        title={t("nav.manual")}
        subtitle={t("manual.intro")}
      />

      {allTopics.length === 0 ? (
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
            onChange={(event) => setQuery(event.target.value)}
          />
          <p role="status" className="sr-only">
            {t("manual.resultCount", { count: found.length })}
          </p>

          {!topic ? (
            <GlassCard>
              <EmptyState
                icon={<SearchX />}
                title={t("manual.noResults")}
                description={t("manual.noResultsBody")}
                action={
                  <Button variant="secondary" onClick={() => setQuery("")}>
                    {t("manual.clear")}
                  </Button>
                }
              />
            </GlassCard>
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
              <GlassCard
                padding="sm"
                className="max-h-72 overflow-y-auto lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)]"
              >
                <TopicList groups={results} selectedId={topic.id} query={query} />
              </GlassCard>

              <div className="flex min-w-0 flex-col gap-4 xl:flex-row-reverse xl:items-start xl:gap-6">
                <nav
                  aria-label={t("manual.onThisPage")}
                  className="glass-strong sticky top-16 z-10 p-3 lg:top-20 xl:top-24 xl:w-48 xl:shrink-0"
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

                <article ref={articleRef} className="min-w-0 flex-1 scroll-mt-40 xl:scroll-mt-24">
                  <GlassCard className="type-body flex flex-col gap-6">
                    <header>
                      <h2 className="type-section">
                        <Highlight text={topic.title} query={query} />
                      </h2>
                      {topic.pages.length > 0 && (
                        <p className="type-label mt-1">
                          <Rich text={topic.pages.map((page) => `\`${page}\``).join(" ")} query={query} />
                        </p>
                      )}
                    </header>
                    {sections.map((section) => (
                      <section
                        key={section.id}
                        id={section.id}
                        tabIndex={-1}
                        aria-labelledby={`${section.id}-title`}
                        className="flex scroll-mt-40 flex-col gap-2 xl:scroll-mt-24"
                      >
                        <h3 id={`${section.id}-title`} className="type-card">
                          {section.title}
                        </h3>
                        {section.body}
                      </section>
                    ))}
                  </GlassCard>
                </article>
              </div>
            </div>
          )}
        </>
      )}
      <BackToTop />
    </>
  );
}
