"use client";

import { NextIntlClientProvider, useNow, useTimeZone } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";

import { fetchPrivateBettyMessages } from "@/lib/betty/private-messages-client";

type Messages = Record<string, unknown>;

function isRecord(value: unknown): value is Messages {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Load private copy after the server-side data-access gate, never into page HTML. */
export function BettyPrivateMessagesProvider({
  children,
  locale,
  messages,
}: {
  children: ReactNode;
  locale: string;
  messages: Messages;
}) {
  const timeZone = useTimeZone();
  const now = useNow();
  const [loaded, setLoaded] = useState<{ base: Messages; betty: Messages } | null>(null);

  useEffect(() => {
    if (!isRecord(messages.betty)) return;
    let active = true;

    void fetchPrivateBettyMessages().then((betty) => {
      if (active && betty) setLoaded({ base: messages, betty });
    });

    return () => {
      active = false;
    };
  }, [messages]);

  const translatedMessages =
    loaded?.base === messages ? { ...messages, betty: loaded.betty } : messages;

  return (
    <NextIntlClientProvider
      locale={locale}
      timeZone={timeZone}
      now={now}
      messages={translatedMessages}
    >
      {children}
    </NextIntlClientProvider>
  );
}
