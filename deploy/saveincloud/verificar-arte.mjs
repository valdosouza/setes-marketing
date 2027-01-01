/* global console, process */
// Desenha um carrossel de exemplo com o mesmo código do worker, sandbox incluído, e apaga as imagens no fim.
// Sai com código 1 se o Chromium não abrir ou se o texto não couber no molde.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { criarRenderArte } from '../../apps/captura/dist/arte.js';

const pasta = await mkdtemp(join(tmpdir(), 'arte-'));
try {
  const inicio = Date.now();
  const render = criarRenderArte(pasta, process.env.ARTE_CHROMIUM_PATH);
  const context = { tenantId: 1 };
  const imagens = await render.criar(context, 1, 1, {
    pilar: 'fiscal', serie: 'Nota sem susto', gancho: 'Sua nota voltou? Veja o que conferir antes', destaque: 'Veja o que conferir antes',
    pergunta: 'Quer ver como funciona na prática?', legenda: 'Exemplo', palavra: 'NOTA', figura: 'nota',
    slides: [
      { tipo: 'texto', titulo: 'A rejeição já diz o motivo', corpo: 'Leia o código e a mensagem antes de mexer em qualquer cadastro.' },
      { tipo: 'lista', titulo: 'Antes de emitir, confira', itens: ['Cadastro do cliente', 'Cadastro do produto', 'Natureza da operação'] },
      { tipo: 'comparacao', titulo: 'Corrija na origem', antes: 'Arrumar só aquela nota', depois: 'Acertar o cadastro' }
    ]
  });
  const bytes = await render.carregar(context, imagens);
  const jpegs = await render.paraJpeg(bytes);
  if (jpegs.some(j => j[0] !== 0xff || j[1] !== 0xd8 || j.length > 8_000_000)) throw new Error('JPEG para o Instagram inválido');
  console.log('[arte] ok: ' + bytes.map(b => b.readUInt32BE(16) + 'x' + b.readUInt32BE(20) + ' com ' + b.length + ' bytes').join(', ') +
    ', JPEG com ' + jpegs.map(j => j.length).join(' e ') + ' bytes' +
    ' em ' + (Date.now() - inicio) + ' ms');
} catch (erro) {
  const linhas = String(erro?.message ?? erro).split('\n').filter(l => !l.includes('<launching>'));
  console.error('[arte] FALHOU: ' + linhas.join('\n').slice(0, 2000));
  process.exitCode = 1;
} finally {
  await rm(pasta, { recursive: true, force: true });
}
