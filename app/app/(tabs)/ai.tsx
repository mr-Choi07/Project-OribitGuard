import AsyncStorage from '@react-native-async-storage/async-storage';
import { Bot, History, Send, Trash2 } from 'lucide-react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, FlatList, KeyboardAvoidingView, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheet } from '@/components/BottomSheet';
import { colors } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import type { ChatResponse } from '@/lib/types';

interface Message {
  id: string;
  text: string;
  sender: 'user' | 'bot';
}
type Status = 'loading' | 'online' | 'offline';

// 지난 대화 기록: 이 기기에 최근 10개까지 저장한다 (서버에는 올리지 않음)
interface Conversation {
  id: string;
  title: string;
  updatedAt: number;
  messages: Message[];
}
const MAX_CONVERSATIONS = 10;
const WELCOME = '안녕하세요! Orbit AI 코치입니다. 등록한 위성의 근접 이벤트와 위험도 판정 근거에 대해 물어보세요.';

const uid = (p: string): string => `${p}-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function TypingBubble() {
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0.3))).current;
  useEffect(() => {
    const anims = dots.map((dot, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 160),
          Animated.timing(dot, { toValue: 1, duration: 300, useNativeDriver: true }),
          Animated.timing(dot, { toValue: 0.3, duration: 300, useNativeDriver: true }),
          Animated.delay((2 - i) * 160),
        ]),
      ),
    );
    anims.forEach((a) => a.start());
    return () => anims.forEach((a) => a.stop());
  }, [dots]);
  return (
    <View style={[s.msgRow, { justifyContent: 'flex-start' }]}>
      <View style={s.avatar}><Bot size={14} color={colors.text} /></View>
      <View style={[s.bubble, s.botBubble, { flexDirection: 'row', gap: 6, paddingVertical: 16 }]}>
        {dots.map((d, i) => (
          <Animated.View key={i} style={{ width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.text, opacity: d }} />
        ))}
      </View>
    </View>
  );
}

// OG-F-014/015: 서버가 사용자의 위성·최신 위험도 평가를 system prompt에 주입해 답변한다
export default function AiScreen() {
  const [status, setStatus] = useState<Status>('loading');
  const [satCount, setSatCount] = useState(0);
  const { user } = useAuth();
  const storeKey = `orbitguard.chats.${user?.uid ?? 'guest'}`;
  const freshMessages = (): Message[] => [{ id: uid('bot'), sender: 'bot', text: WELCOME }];
  const [messages, setMessages] = useState<Message[]>(freshMessages);
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [curId, setCurId] = useState<string>(() => uid('conv'));
  const [historyOpen, setHistoryOpen] = useState(false);
  const dirty = useRef(false);
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const list = useRef<FlatList<Message>>(null);

  const loadStatus = useCallback(async () => {
    try {
      const r = await api.get<{ satelliteCount: number }>('/ai/status');
      setSatCount(r.satelliteCount);
      setStatus('online');
    } catch {
      setStatus('offline');
    }
  }, []);
  useEffect(() => { void loadStatus(); }, [loadStatus]);

  // 저장된 대화 불러오기
  useEffect(() => {
    AsyncStorage.getItem(storeKey)
      .then((raw) => {
        if (raw) setConvs(JSON.parse(raw) as Conversation[]);
      })
      .catch(() => undefined);
  }, [storeKey]);

  const persist = (next: Conversation[]): void => {
    setConvs(next);
    AsyncStorage.setItem(storeKey, JSON.stringify(next)).catch(() => undefined);
  };

  // 사용자가 질문을 보낸 뒤(답변까지 끝난 시점)에만 현재 대화를 저장한다
  useEffect(() => {
    if (!dirty.current || typing) return;
    const firstUser = messages.find((m) => m.sender === 'user');
    if (!firstUser) return;
    dirty.current = false;
    const conv: Conversation = { id: curId, title: firstUser.text.slice(0, 30), updatedAt: Date.now(), messages };
    persist([conv, ...convs.filter((c) => c.id !== curId)].slice(0, MAX_CONVERSATIONS));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, typing]);

  const newConversation = (): void => {
    if (typing) return;
    setMessages(freshMessages());
    setCurId(uid('conv'));
    setHistoryOpen(false);
  };
  const openConversation = (c: Conversation): void => {
    if (typing) return;
    dirty.current = false;
    setMessages(c.messages);
    setCurId(c.id);
    setHistoryOpen(false);
  };
  const removeConversation = (id: string): void => {
    persist(convs.filter((c) => c.id !== id));
    if (id === curId) newConversation();
  };

  const send = async (): Promise<void> => {
    const text = input.trim();
    if (!text || typing) return;
    dirty.current = true;
    setMessages((p) => [...p, { id: uid('user'), sender: 'user', text }]);
    setInput('');
    setTyping(true);
    try {
      // 이어지는 질문을 위해 최근 대화(환영 문구·오류 메시지 제외)를 함께 보낸다
      const history = messages
        .filter((m) => m.text !== WELCOME && !m.id.startsWith('err'))
        .slice(-8)
        .map((m) => ({ role: m.sender === 'user' ? 'user' : 'assistant', content: m.text }));
      const r = await api.post<ChatResponse>('/ai/chat', { question: text, history }, 45000);
      setSatCount(r.satCount);
      setStatus(r.mode === 'fallback' ? 'offline' : 'online');
      setMessages((p) => [...p, { id: uid('bot'), sender: 'bot', text: r.answer }]);
    } catch (e) {
      setStatus('offline');
      setMessages((p) => [...p, { id: uid('err'), sender: 'bot', text: `${(e as Error).message}\n일반 안내 모드로 전환되었습니다.` }]);
    } finally {
      setTyping(false);
      setTimeout(() => list.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  const color = status === 'online' ? colors.success : status === 'offline' ? colors.danger : colors.textSubtle;
  const label = status === 'online' ? `온라인 · 위성 ${satCount}기 연결` : status === 'offline' ? '오프라인' : '연결 중';

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.header}>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Orbit AI 코치</Text>
          <Text style={s.sub}>내 위성 데이터를 근거로 답해요</Text>
        </View>
        <TouchableOpacity onPress={() => setHistoryOpen(true)} style={s.histBtn} accessibilityLabel="대화 기록">
          <History size={16} color={colors.text} />
          <Text style={s.histText}>기록</Text>
        </TouchableOpacity>
        <View style={[s.badge, { borderColor: `${color}66` }]}>
          <View style={[s.dot, { backgroundColor: color }]} />
          <Text style={[s.badgeText, { color }]}>{label}</Text>
        </View>
      </View>

      <FlatList
        ref={list}
        data={messages}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 16, gap: 12 }}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        ListFooterComponent={typing ? <TypingBubble /> : null}
        renderItem={({ item }) => (
          <View style={[s.msgRow, { justifyContent: item.sender === 'user' ? 'flex-end' : 'flex-start' }]}>
            {item.sender === 'bot' ? <View style={s.avatar}><Bot size={14} color={colors.text} /></View> : null}
            <View style={[s.bubble, item.sender === 'user' ? s.userBubble : s.botBubble]}>
              <Text style={item.sender === 'user' ? s.userText : s.botText}>{item.text}</Text>
            </View>
          </View>
        )}
      />

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
        <View style={s.footer}>
          <TextInput
            style={s.input}
            value={input}
            onChangeText={setInput}
            placeholder={typing ? '답변을 기다리는 중...' : '가장 위험한 이벤트가 뭐야?'}
            placeholderTextColor={colors.textSubtle}
            editable={!typing}
            maxLength={500}
            multiline
            onKeyPress={(e) => {
              // 웹: Enter = 전송, Shift+Enter = 줄바꿈 (멀티라인 입력창은 onSubmitEditing 이 동작하지 않는다)
              const ev = e.nativeEvent as unknown as { key: string; shiftKey?: boolean };
              if (Platform.OS === 'web' && ev.key === 'Enter' && !ev.shiftKey) {
                (e as unknown as { preventDefault: () => void }).preventDefault();
                void send();
              }
            }}
          />
          <TouchableOpacity
            onPress={() => void send()}
            disabled={typing || !input.trim()}
            style={[s.send, input.trim() && !typing ? { backgroundColor: colors.primary } : null]}
          >
            <Send size={18} color={input.trim() && !typing ? '#fff' : colors.textSubtle} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      <BottomSheet visible={historyOpen} title="내 대화" onClose={() => setHistoryOpen(false)}>
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: -6 }}>이 기기에 최근 {MAX_CONVERSATIONS}개까지 저장돼요. 다른 기기와는 동기화되지 않아요.</Text>
        <TouchableOpacity onPress={newConversation} style={s.newBtn}>
          <Text style={s.newBtnText}>+ 새 대화</Text>
        </TouchableOpacity>
        {convs.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 14, textAlign: 'center', paddingVertical: 18 }}>아직 저장된 대화가 없어요</Text>
        ) : (
          <View style={{ gap: 8 }}>
            {convs.map((c) => (
              <View key={c.id} style={[s.convRow, c.id === curId ? { backgroundColor: colors.bgSurface } : null]}>
                <TouchableOpacity style={{ flex: 1 }} onPress={() => openConversation(c)}>
                  <Text style={s.convTitle} numberOfLines={1}>{c.title}</Text>
                  <Text style={s.convDate}>{new Date(c.updatedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => removeConversation(c.id)} hitSlop={10} accessibilityLabel="대화 삭제">
                  <Trash2 size={18} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}
      </BottomSheet>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  histBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: colors.borderStrong },
  histText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  newBtn: { height: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center' },
  newBtnText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  convRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14 },
  convTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  convDate: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 8 },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  sub: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, borderWidth: 1, backgroundColor: colors.bgSurface },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  msgRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  avatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.bgSurface, alignItems: 'center', justifyContent: 'center' },
  bubble: { maxWidth: '80%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  userBubble: { backgroundColor: colors.primary, borderBottomRightRadius: 4 },
  botBubble: { backgroundColor: colors.bgCard, borderBottomLeftRadius: 4, borderWidth: 1, borderColor: colors.border },
  userText: { color: '#fff', fontSize: 15, lineHeight: 22 },
  botText: { color: colors.text, fontSize: 15, lineHeight: 22 },
  footer: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, padding: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.bgCard },
  input: { flex: 1, minHeight: 46, maxHeight: 120, backgroundColor: colors.bgSurface, borderRadius: 23, paddingHorizontal: 18, paddingVertical: 12, color: colors.text, fontSize: 15 },
  send: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.bgSurface, alignItems: 'center', justifyContent: 'center' },
});
