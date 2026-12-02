import { expect, it, vi } from 'vitest';
import { lerTelegram, Telegram } from '../src/telegram.js';
import updates from './fixtures/updates.json';

it('normaliza texto, voz, áudio e a maior foto disponível', () => {
  expect(lerTelegram(updates.texto)).toMatchObject({ chat: '715001', id: '11', texto: updates.texto.message.text });
  expect(lerTelegram(updates.voz)?.anexo).toEqual({ tipo: 'audio', id: 'voz-simulada', tamanho: 4 });
  expect(lerTelegram(updates.audio)?.anexo).toEqual({ tipo: 'audio', id: 'audio-simulado', tamanho: 4 });
  expect(lerTelegram(updates.foto)).toMatchObject({
    legenda: 'Legenda da foto', anexo: { tipo: 'imagem', id: 'foto-grande' }
  });
  expect(lerTelegram({ update_id: 1, edited_message: updates.texto.message })).toBeUndefined();
  expect(lerTelegram({ ...updates.texto, message: { ...updates.texto.message, chat: { type: 'group', id: 1 } } }))
    .toBeUndefined();
  expect(lerTelegram({ update_id: '1' })).toBeUndefined();
});

it('rejeita arquivos grandes e caminhos inválidos retornados pela API', async () => {
  const requisitar = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(JSON.stringify({ ok: true, result: { file_path: 'voice/../segredo.ogg' } }))
  );
  const telegram = new Telegram('1:token-falso', requisitar);
  await expect(telegram.baixar({ id: 'a', tipo: 'audio', tamanho: 21 * 1024 * 1024 })).rejects.toThrow(/20 MB/);
  expect(requisitar).not.toHaveBeenCalled();
  await expect(telegram.baixar({ id: 'a', tipo: 'audio' })).rejects.toThrow(/Caminho/);
  expect(requisitar).toHaveBeenCalledTimes(1);
});

it('omite o token de erros de transporte', async () => {
  const telegram = new Telegram('1:segredo', async (url) => { throw new Error(String(url)); });
  await expect(telegram.enviar('123', 'teste')).rejects.toThrow(/^Falha de conexão com o Telegram$/);
});
