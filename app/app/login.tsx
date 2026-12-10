import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BottomSheet } from '@/components/BottomSheet';
import { Button, ErrorBox } from '@/components/ui';
import { colors, radius } from '@/constants/theme';
import { useAuth, validateCredentials } from '@/context/AuthContext';
import { useDemo } from '@/lib/useDemo';

const DEMO_EMAIL = 'demo@orbitguard.test';
const DEMO_PASSWORD = 'orbitguard-demo';

// OG-F-001: 이메일/비밀번호 로그인. 입력값은 300ms 디바운스로 실시간 검증한다.
export default function LoginScreen() {
  const { login, signup, devMode } = useAuth();
  const demo = useDemo();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [sheet, setSheet] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const touched = useRef(false);

  useEffect(() => {
    if (!touched.current) return;
    const t = setTimeout(() => setHint(validateCredentials(email, password)), 300);
    return () => clearTimeout(t);
  }, [email, password]);

  const submit = async (): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      if (mode === 'login') await login(email, password);
      else await signup(email, password, name.trim());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const enterDemo = async (): Promise<void> => {
    setError(null);
    setBusy(true);
    try {
      await login(DEMO_EMAIL, DEMO_PASSWORD);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  const openSheet = (m: 'login' | 'signup'): void => {
    setMode(m);
    setError(null);
    setSheet(true);
  };

  return (
    <SafeAreaView style={s.safe}>
      <View style={s.hero}>
        <Text style={s.eyebrow}>CONJUNCTION ASSESSMENT</Text>
        <Text style={s.brand}>Orbit{'\n'}Guard</Text>
        <Text style={s.tagline}>
          소형위성 운영자를 위한{'\n'}충돌위험 예측·의사결정 지원
        </Text>
      </View>

      <View style={s.actions}>
        {devMode && demo ? <Button label="데모로 바로 입장" onPress={() => void enterDemo()} loading={busy && !sheet} /> : null}
        <Button label="로그인" variant={devMode && demo ? 'ghost' : 'primary'} onPress={() => openSheet('login')} />
        <TouchableOpacity onPress={() => openSheet('signup')}>
          <Text style={s.link}>계정이 없으신가요? <Text style={{ color: colors.text, fontWeight: '800' }}>회원가입</Text></Text>
        </TouchableOpacity>
        {devMode ? <Text style={s.dev}>개발 모드 · Firebase 미설정 (아무 이메일/6자 이상 비밀번호 사용 가능)</Text> : null}
        {error && !sheet ? <ErrorBox message={error} /> : null}
      </View>

      <BottomSheet visible={sheet} title={mode === 'login' ? '로그인' : '회원가입'} onClose={() => setSheet(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
            {mode === 'signup' ? (
              <TextInput style={s.input} placeholder="이름" placeholderTextColor={colors.textSubtle} value={name} onChangeText={setName} maxLength={50} />
            ) : null}
            <TextInput
              style={s.input}
              placeholder="이메일"
              placeholderTextColor={colors.textSubtle}
              autoCapitalize="none"
              keyboardType="email-address"
              value={email}
              onChangeText={(v) => {
                touched.current = true;
                setEmail(v);
              }}
            />
            <TextInput
              style={s.input}
              placeholder="비밀번호 (6자 이상)"
              placeholderTextColor={colors.textSubtle}
              secureTextEntry
              value={password}
              onChangeText={(v) => {
                touched.current = true;
                setPassword(v);
              }}
              onSubmitEditing={() => void submit()}
            />
            {hint ? <Text style={s.hint}>{hint}</Text> : null}
            {error ? <ErrorBox message={error} /> : null}
            <Button
              label={mode === 'login' ? '로그인' : '가입하기'}
              onPress={() => void submit()}
              loading={busy}
              disabled={Boolean(validateCredentials(email, password))}
            />
          </ScrollView>
        </KeyboardAvoidingView>
      </BottomSheet>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg, justifyContent: 'space-between' },
  hero: { paddingHorizontal: 28, paddingTop: 72 },
  eyebrow: { color: colors.textSubtle, fontSize: 12, fontWeight: '800', letterSpacing: 2 },
  brand: { color: colors.text, fontSize: 64, fontWeight: '900', letterSpacing: -3, lineHeight: 64, marginTop: 14 },
  tagline: { color: colors.textMuted, fontSize: 16, lineHeight: 24, marginTop: 20 },
  actions: { paddingHorizontal: 24, paddingBottom: 36, gap: 12 },
  link: { color: colors.textMuted, textAlign: 'center', fontSize: 14, marginTop: 6 },
  dev: { color: colors.textSubtle, fontSize: 12, textAlign: 'center', marginTop: 4 },
  input: {
    height: 54,
    borderRadius: radius.button,
    backgroundColor: colors.bgSurface,
    paddingHorizontal: 18,
    color: colors.text,
    fontSize: 16,
  },
  hint: { color: colors.warning, fontSize: 13, marginLeft: 4 },
});
