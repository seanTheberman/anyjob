"use client";

import { JobManagement } from "@/components/jobs/JobManagement";
import { ProviderLayout } from "@/components/provider/ProviderLayout";
import { MessageCircle, Search, Send, Paperclip, User, Share2, X, ArrowLeft } from "lucide-react";
import { Suspense, useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { BlockedUsers, ChatSafetyActions } from "@/components/safety/ChatSafetyControls";
import { chatSendAttempt, chatSendPayload, type ChatSendAttempt } from "@/lib/chat/attachments";
import { MessageAttachments } from "@/components/chat/MessageAttachments";
import { MessageContent } from "@/components/chat/MessageContent";
import { ReferralDialog } from "@/components/chat/ReferralDialog";

interface Conversation {
  id: string;
  client_id: string;
  provider_id: string;
  bid_id?: string;
  inquiry_id?: string;
  is_active: boolean;
  created_at: string;
  client?: {
    id: string;
    first_name: string;
    last_name: string;
  };
  provider?: {
    id: string;
    first_name: string;
    last_name: string;
  };
  last_message?: {
    content: string;
    created_at: string;
    sender_id: string;
  };
  unread_count?: number;
}

interface Message {
  attachments?: unknown[];
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
  is_read: boolean;
}

function MessagesPageContent() {
  const requestedConversation = useSearchParams().get("conversation");
  const appliedRequested = useRef<string | null>(null);
  const [listError, setListError] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(null);
  const [mobileConversationOpen, setMobileConversationOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [newMessage, setNewMessage] = useState("");
  const [sendError, setSendError] = useState("");
  const [sending, setSending] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [showReferralModal, setShowReferralModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const selectedIdRef = useRef<string | null>(null);
  const sendAttempt = useRef<ChatSendAttempt | null>(null);
  selectedIdRef.current = selectedConversation?.id || null;
  const supabase = useMemo(() => createClient(), []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    const container = messagesScrollRef.current;
    if (container) {
      container.scrollTo({ top: container.scrollHeight, behavior });
      return;
    }
    messagesEndRef.current?.scrollIntoView({ behavior, block: "end" });
  }, []);

  useEffect(() => {
    const getUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) setCurrentUserId(user.id);
    };
    getUser();
  }, [supabase]);

  const fetchConversations = useCallback(async () => {
    try {
      const response = await fetch("/api/chat?action=conversations", { signal: AbortSignal.timeout(25000) });
      if (response.ok) {
        const data = await response.json();
        setConversations(data.conversations || []);
        setListError("");
        if (requestedConversation && appliedRequested.current !== requestedConversation) {
          const requested = (data.conversations || []).find((row: Conversation) => row.id === requestedConversation);
          setSelectedConversation(requested || null);
          setMessages([]);
          setMobileConversationOpen(Boolean(requested));
          if (!requested) { setListError("This conversation is unavailable or you no longer have access."); return; }
          appliedRequested.current = requestedConversation;
          return;
        }
        if (data.conversations && data.conversations.length > 0) {
          setSelectedConversation((current) => data.conversations.find((row: Conversation) => row.id === current?.id) || data.conversations[0]);
        } else {
          setSelectedConversation(null);
          setMessages([]);
        }
      } else {
        setListError("Conversations could not be loaded. Please retry.");
      }
    } catch (error) {
      setListError("Conversations could not be loaded. Please retry.");
      console.error("Error fetching conversations:", error);
    } finally {
      setLoading(false);
    }
  }, [requestedConversation]);

  const fetchMessages = useCallback(async (conversationId: string) => {
    try {
      const response = await fetch(`/api/chat?action=messages&conversation_id=${conversationId}`, { signal: AbortSignal.timeout(25000) });
      if (response.ok) {
        const data = await response.json();
        if (selectedIdRef.current !== conversationId) return;
        setMessages(data.messages || []);
        setSendError("");
        requestAnimationFrame(() => scrollToBottom("auto"));
      } else {
        if (selectedIdRef.current !== conversationId) return;
        setMessages([]);
        const payload = await response.json().catch(() => ({}));
        setSendError(payload.error || "Could not load this conversation.");
      }
    } catch (error) {
      console.error("Error fetching messages:", error);
      if (selectedIdRef.current === conversationId) setSendError("Could not load messages. Please try again.");
    }
  }, [scrollToBottom]);

  useEffect(() => {
    fetchConversations();
  }, [fetchConversations]);

  const selectedId = selectedConversation?.id;
  useEffect(() => {
    setNewMessage("");
    setSelectedFile(null);
    if (selectedId) {
      setMessages([]);
      setSendError("");
      void fetchMessages(selectedId);
    }
  }, [fetchMessages, selectedId]);

  useEffect(() => {
    if (!currentUserId) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      if (selectedIdRef.current) void fetchMessages(selectedIdRef.current);
      void fetchConversations();
    };
    const channel = supabase.channel(`provider-mail:${currentUserId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "eloo_messages" }, refresh)
      .subscribe();
    // Recover missed websocket events when reconnecting or resuming the tab.
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      void supabase.removeChannel(channel);
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [currentUserId, fetchConversations, fetchMessages, supabase]);

  useLayoutEffect(() => {
    requestAnimationFrame(() => scrollToBottom("auto"));
  }, [messages.length, selectedConversation?.id, scrollToBottom]);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
    }
  };

  const handleSendAttachment = async () => {
    await sendMessage();
  };

  const sendMessage = async () => {
    if ((!newMessage.trim() && !selectedFile) || !selectedConversation || sending) return;
    setSending(true);
    setSendError("");

    try {
      sendAttempt.current = chatSendAttempt(sendAttempt.current, selectedConversation.id,
        newMessage.trim() || `Attachment: ${selectedFile?.name}`, selectedFile);
      const payload = await chatSendPayload(sendAttempt.current);
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(25000),
      });

      if (response.ok) {
        const data = await response.json().catch(() => null);
        setNewMessage("");
        setSelectedFile(null);
        sendAttempt.current = null;
        if (data?.message) {
          setMessages((current) => (current.some((message) => message.id === data.message.id) ? current : [...current, data.message]));
        }
        requestAnimationFrame(() => scrollToBottom("auto"));
        fetchMessages(selectedConversation.id);
        fetchConversations(); // Refresh conversations to update last message
      } else {
        const payload = await response.json().catch(() => ({}));
        setSendError(payload.error || "Message was not sent. Try again.");
      }
    } catch (error) {
      console.error("Error sending message:", error);
      setSendError(error instanceof Error ? error.message : "Message was not sent. Check your connection and retry.");
    } finally {
      setSending(false);
    }
  };

  const getClientName = (conversation: Conversation) => {
    // For provider view, show client name
    if (conversation.client?.first_name) {
      return `${conversation.client.first_name} ${conversation.client.last_name || ""}`.trim();
    }
    
    // Fallback: try to get from the first message (client's message)
    const clientMessage = messages.find(m => m.sender_id !== currentUserId);
    if (clientMessage && clientMessage.sender_id === conversation.client_id) {
      // If we have the client ID, we can use a default name
      return "Client";
    }
    
    return "Client";
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  };

  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now.getTime() - date.getTime());
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (diffDays === 1) return "Today";
    if (diffDays === 2) return "Yesterday";
    if (diffDays <= 7) return `${diffDays - 1} days ago`;
    return date.toLocaleDateString();
  };

  if (loading || !currentUserId) {
    return (
      <ProviderLayout>
        <div className="max-w-6xl mx-auto mt-4 lg:mt-6">
          <div className="text-center py-12">
            <p>Loading messages...</p>
          </div>
        </div>
      </ProviderLayout>
    );
  }

  return (
    <ProviderLayout>
      <div className="max-w-6xl mx-auto mt-4 lg:mt-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Messages</h1>
          <p className="text-gray-600">Communicate with your clients</p>
          <BlockedUsers onUnblocked={() => void fetchConversations()} />
          {listError && <p role="alert" className="mt-2 text-sm text-red-600">{listError} <button type="button" onClick={() => void fetchConversations()} className="underline">Retry</button></p>}
        </div>

        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          <div className="grid h-[calc(100dvh-11rem)] min-h-[34rem] grid-cols-1 md:grid-cols-3">
            {/* Conversation List */}
            <div className={`min-h-0 min-w-0 border-r border-gray-200 flex-col ${mobileConversationOpen && selectedConversation ? "hidden md:flex" : "flex"}`}>
              <div className="p-4 border-b border-gray-200">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Search messages..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="flex-1 overflow-y-auto">
                {conversations.length === 0 ? (
                  <div className="p-4 text-center text-gray-500">
                    <MessageCircle className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                    <p>No conversations yet</p>
                    <p className="text-sm">Conversations will appear when a bid is accepted</p>
                  </div>
                ) : (
                  conversations
                    .filter((conv) =>
                      getClientName(conv).toLowerCase().includes(searchQuery.toLowerCase())
                    )
                    .map((conversation) => (
                      <button
                        key={conversation.id}
                        onClick={() => { setSelectedConversation(conversation); setMobileConversationOpen(true); }}
                        disabled={sending}
                        className={`w-full p-4 flex items-start gap-3 hover:bg-gray-50 transition-colors border-b border-gray-100 ${
                          selectedConversation?.id === conversation.id ? "bg-blue-50" : ""
                        }`}
                      >
                        <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0">
                          <User className="w-5 h-5 text-gray-500" />
                        </div>
                        <div className="min-w-0 flex-1 text-left">
                          <div className="mb-1 flex min-w-0 items-center justify-between gap-2">
                            <h3 className="min-w-0 truncate font-semibold text-gray-900">{getClientName(conversation)}</h3>
                            <span className="shrink-0 text-xs text-gray-500">
                              {formatDate(conversation.last_message?.created_at || conversation.created_at)}
                            </span>
                          </div>
                          <p className="text-sm text-gray-600 truncate">
                            {conversation.last_message?.content || "No messages yet"}
                          </p>
                        </div>
                        {(conversation.unread_count || 0) > 0 && (
                          <div className="w-5 h-5 bg-blue-500 text-white rounded-full flex items-center justify-center text-xs">
                            {conversation.unread_count!}
                          </div>
                        )}
                      </button>
                    ))
                )}
              </div>
            </div>

            {/* Chat Window */}
            <div className={`md:col-span-2 min-h-0 min-w-0 flex-col ${mobileConversationOpen && selectedConversation ? "flex" : "hidden md:flex"}`}>
              {selectedConversation ? (
                <>
                  {/* Chat Header */}
                  <div className="shrink-0 border-b border-gray-200 p-4">
                    <button type="button" onClick={() => setMobileConversationOpen(false)} disabled={sending}
                      className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-md md:hidden" aria-label="Back to conversations" title="Back to conversations">
                      <ArrowLeft className="h-5 w-5" />
                    </button>
                    <a
                      href={`/profile/${selectedConversation.client_id}`}
                      className="flex items-center gap-3 hover:bg-gray-50 rounded-lg p-2 transition-colors"
                    >
                      <div className="w-10 h-10 rounded-full bg-gray-200 flex items-center justify-center">
                        <User className="w-5 h-5 text-gray-500" />
                      </div>
                      <div>
                        <h3 className="font-semibold text-gray-900">{getClientName(selectedConversation)}</h3>
                      </div>
                    </a>
                    {selectedConversation.inquiry_id && <JobManagement key={selectedConversation.inquiry_id} jobId={selectedConversation.inquiry_id} />}
                    <ChatSafetyActions key={selectedConversation.id} targetUserId={selectedConversation.client_id} conversationId={selectedConversation.id} onBlocked={() => { setSelectedConversation(null); setMobileConversationOpen(false); setMessages([]); void fetchConversations(); }} />
                  </div>
                  {sendError && <p role="alert" className="px-4 py-2 text-sm text-red-700">{sendError}</p>}

                  {/* Messages */}
                  <div ref={messagesScrollRef} className="min-h-0 flex-1 overflow-y-auto p-4">
                    {messages.length === 0 ? (
                      <div className="flex h-full items-center justify-center text-center text-gray-500">
                        <p>No messages yet. Start the conversation!</p>
                      </div>
                    ) : (
                      <div className="space-y-4 pb-2">
                        {messages.map((message) => {
                          const isMine = message.sender_id === currentUserId;
                          return (
                            <div
                              key={message.id}
                              className={`flex ${isMine ? "justify-end" : "justify-start"}`}
                            >
                              <div
                                className={`max-w-[min(72%,44rem)] break-words rounded-2xl px-4 py-2.5 shadow-sm ${
                                  isMine
                                    ? "rounded-br-md bg-red-600 text-white"
                                    : "rounded-bl-md bg-gray-100 text-gray-900"
                                }`}
                              >
                                <MessageContent content={message.content} />
                                <MessageAttachments messageId={message.id} attachments={message.attachments} />
                                <p
                                  className={`mt-1 text-[10px] ${
                                    isMine
                                      ? "text-red-100"
                                      : "text-gray-500"
                                  }`}
                                >
                                  {formatTime(message.created_at)}
                                </p>
                              </div>
                            </div>
                          );
                        })}
                        <div ref={messagesEndRef} />
                      </div>
                    )}
                  </div>

                  {/* Message Input */}
                  <div className="shrink-0 space-y-3 border-t border-gray-200 p-4">
                    {/* Message Input */}
                    <div className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Type a message..."
                        value={newMessage}
                        disabled={sending}
                        onChange={(e) => setNewMessage(e.target.value)}
                        className="flex-1 px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                        onKeyDown={(e) => e.key === "Enter" && sendMessage()}
                      />
                      <button
                        onClick={selectedFile ? handleSendAttachment : sendMessage}
                        disabled={sending}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-red-600 text-white transition-colors hover:bg-red-700"
                        title="Send"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Action bar beneath input */}
                    <div className="flex items-center gap-3 text-gray-600">
                      <label className="flex items-center gap-1 cursor-pointer hover:text-gray-800">
                        <input
                          type="file"
                          onChange={handleFileSelect}
                          className="hidden"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          disabled={sending}
                        />
                        <Paperclip className="w-5 h-5" />
                        <span className="text-sm">Attach</span>
                      </label>

                      {selectedFile && (
                        <div className="flex items-center gap-2 px-2 py-1 bg-gray-100 rounded-lg">
                          <span className="text-sm text-gray-700 truncate max-w-[160px]">{selectedFile.name}</span>
                          <button
                            onClick={() => setSelectedFile(null)}
                            disabled={sending}
                            className="text-gray-500 hover:text-gray-700"
                            title="Remove"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      <button
                        onClick={() => setShowReferralModal(true)}
                        className="flex items-center gap-1 text-sm hover:text-gray-800"
                        title="Recommend a freelancer in this chat"
                      >
                        <Share2 className="w-5 h-5" />
                        <span>Refer</span>
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-gray-500">
                  <div className="text-center">
                    <MessageCircle className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                    <p>Select a conversation to start chatting</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {showReferralModal && selectedConversation && <ReferralDialog key={selectedConversation.id}
        conversationId={selectedConversation.id} excludedIds={[selectedConversation.client_id, selectedConversation.provider_id]}
        onClose={() => setShowReferralModal(false)} onSent={message => {
          setMessages(current => current.some(row => row.id === message.id) ? current : [...current, message]);
          void fetchConversations();
        }} />}

    </ProviderLayout>
  );
}

export default function MessagesPage() {
  return <Suspense fallback={<ProviderLayout><p role="status">Loading conversations…</p></ProviderLayout>}><MessagesPageContent /></Suspense>;
}
