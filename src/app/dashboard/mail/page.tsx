"use client";

import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { ConversationList } from "@/components/chat/ConversationList";
import { ChatWindow } from "@/components/chat/ChatWindow";
import { useState, useEffect, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { BlockedUsers } from "@/components/safety/ChatSafetyControls";

interface Conversation {
  id: string;
  client_id: string;
  provider_id: string;
  bid_id?: string;
  is_active: boolean;
  client?: { id: string; first_name: string; last_name: string; profile_image_url?: string };
  provider?: { id: string; first_name: string; last_name: string; profile_image_url?: string };
  last_message?: { content: string; created_at: string; sender_id: string };
  unread_count?: number;
}

export default function MailPage() {
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [safetyRevision, setSafetyRevision] = useState(0);
  const [requestedConversationId, setRequestedConversationId] = useState<string | undefined>();
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    let active = true;
    setRequestedConversationId(new URLSearchParams(window.location.search).get("conversation") || undefined);
    const getUser = async () => {
      const claimsResult = await supabase.auth.getClaims().catch(() => null);
      const claimUserId = claimsResult?.data?.claims?.sub;
      if (active && typeof claimUserId === "string" && claimUserId) {
        setCurrentUserId(claimUserId);
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();
      if (active) setCurrentUserId(session?.user?.id || null);
    };
    getUser();
    return () => {
      active = false;
    };
  }, [supabase]);

  return (
    <DashboardLayout>
      <div className="mx-auto h-[calc(100dvh-9.5rem-env(safe-area-inset-bottom))] min-h-0 max-w-7xl lg:h-[calc(100dvh-7rem)]">
        <div className="flex h-full min-h-0 overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
          {/* Conversation List */}
          <div className={`w-full shrink-0 border-r border-gray-200 dark:border-gray-700 md:w-80 ${selectedConversation ? "hidden md:flex" : "flex"} flex-col`}>
            <div className="shrink-0 border-b border-gray-200 p-4 dark:border-gray-700">
              <h1 className="text-xl font-bold text-gray-900 dark:text-white">Messages</h1>
              <BlockedUsers onUnblocked={() => setSafetyRevision(value => value + 1)} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              {currentUserId ? (
                <ConversationList
                  key={safetyRevision}
                  currentUserId={currentUserId}
                  selectedId={selectedConversation?.id}
                  onSelect={(conv) => setSelectedConversation(conv)}
                  autoSelectFirst
                  requestedConversationId={requestedConversationId}
                />
              ) : (
                <div className="space-y-4 p-4">
                  <div className="h-16 rounded-lg bg-gray-100 motion-safe:animate-pulse dark:bg-gray-800" />
                  <div className="h-16 rounded-lg bg-gray-100 motion-safe:animate-pulse dark:bg-gray-800" />
                  <div className="h-16 rounded-lg bg-gray-100 motion-safe:animate-pulse dark:bg-gray-800" />
                </div>
              )}
            </div>
          </div>

          {/* Chat Window */}
          <div className={`min-w-0 flex-1 ${!selectedConversation ? "hidden md:flex" : "flex"}`}>
            {currentUserId ? (
              <ChatWindow
                key={selectedConversation?.id}
                conversationId={selectedConversation?.id}
                conversationSummary={selectedConversation}
                currentUserId={currentUserId}
                onBack={() => setSelectedConversation(null)}
                onBlocked={() => { setSelectedConversation(null); setSafetyRevision(value => value + 1); }}
              />
            ) : (
              <div className="flex flex-1 items-center justify-center text-gray-500 dark:text-gray-400">
                Loading messages...
              </div>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
