import React, { useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TextInput } from 'react-native';
import { Button, Card, ErrorBox, Row, Screen, SectionTitle } from '@/components/ui';
import { colors } from '@/constants/theme';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/lib/api';
import { useDemo } from '@/lib/useDemo';

// OG-F-016: 사용자 정보 수정 / 로그아웃 / 회원탈퇴
export default function MyPageScreen() {
  const { user, devMode, logout, updateName, deleteAccount } = useAuth();
  const demo = useDemo();
  const [name, setName] = useState(user?.name ?? '');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'delete' | 'seed' | 'reset' | null>(null);

  const save = async (): Promise<void> => {
    setError(null);
    setMessage(null);
    if (!name.trim()) {
      setError('이름을 입력해주세요');
      return;
    }
    setBusy('save');
    try {
      await updateName(name.trim());
      setMessage('저장했습니다');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const runDemo = async (kind: 'seed' | 'reset'): Promise<void> => {
    setError(null);
    setMessage(null);
    setBusy(kind);
    try {
      await api.post(kind === 'seed' ? '/demo/seed' : '/demo/reset', undefined, 60000);
      setMessage(kind === 'seed' ? '데모 위성 3기를 불러왔어요' : '내 데이터를 모두 초기화했어요');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const doDelete = async (): Promise<void> => {
    setError(null);
    setBusy('delete');
    try {
      await deleteAccount(devMode ? undefined : password);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const confirmDelete = (): void => {
    const msg = '등록한 위성, 이벤트, 알림 설정, 채팅 기록이 모두 삭제되며 되돌릴 수 없습니다.';
    if (Platform.OS === 'web') {
      if (window.confirm(`회원탈퇴\n${msg}`)) void doDelete();
      return;
    }
    Alert.alert('회원탈퇴', msg, [
      { text: '취소', style: 'cancel' },
      { text: '탈퇴', style: 'destructive', onPress: () => void doDelete() },
    ]);
  };

  return (
    <Screen scroll>
      <SectionTitle>계정 정보</SectionTitle>
      <Card>
        <Row label="이메일" value={user?.email ?? '-'} />
        <Text style={s.label}>이름</Text>
        <TextInput style={s.input} value={name} onChangeText={setName} maxLength={50} placeholderTextColor={colors.textSubtle} />
        <Button label="저장" onPress={() => void save()} loading={busy === 'save'} style={{ marginTop: 12 }} />
        {message ? <Text style={s.ok}>{message}</Text> : null}
      </Card>

      {error ? <ErrorBox message={error} /> : null}

      {demo ? (
        <>
          <SectionTitle>시연 도구</SectionTitle>
          <Card style={{ gap: 10 }}>
            <Text style={s.label}>시연 모드 서버입니다. 위성·이벤트는 합성 데이터예요.</Text>
            <Button label="데모 위성 3기 불러오기" onPress={() => void runDemo('seed')} loading={busy === 'seed'} />
            <Button label="내 데이터 초기화 (처음부터 다시)" variant="ghost" onPress={() => void runDemo('reset')} loading={busy === 'reset'} />
          </Card>
        </>
      ) : null}

      <SectionTitle>계정 관리</SectionTitle>
      <Button label="로그아웃" variant="ghost" onPress={() => void logout()} />

      <Card style={{ gap: 10, marginTop: 8 }}>
        <Text style={s.danger}>회원탈퇴</Text>
        {!devMode ? (
          <TextInput
            style={s.input}
            placeholder="현재 비밀번호"
            placeholderTextColor={colors.textSubtle}
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
        ) : null}
        <Button label="계정 삭제" variant="danger" onPress={confirmDelete} loading={busy === 'delete'} disabled={!devMode && !password} />
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  label: { color: colors.textMuted, fontSize: 14, marginTop: 10, marginBottom: 6 },
  input: { height: 52, borderRadius: 14, backgroundColor: colors.bgSurface, paddingHorizontal: 14, color: colors.text, fontSize: 15 },
  ok: { color: colors.success, fontSize: 13, marginTop: 8 },
  danger: { color: colors.danger, fontSize: 15, fontWeight: '800' },
});
