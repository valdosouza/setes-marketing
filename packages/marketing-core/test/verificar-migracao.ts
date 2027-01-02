import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { expect } from 'vitest';
import { migrateDown, migrateUp } from '../src/db/migrations.js';

// Leva um banco com dados da versão anterior pela migração 0007, na subida, na descida e na recusa.
export async function verificarMigracao0007(pool: Pool, origem: string, config: object) {
  const anteriores = await mkdtemp(join(tmpdir(), 'migracoes-test-'));
  // A prova é da 0007: as migrações seguintes ficam de fora para subir e descer uma só.
  const migracoes = await mkdtemp(join(tmpdir(), 'migracoes-0007-'));
  const linha = async (sql: string) => (await pool.query<RowDataPacket[]>(sql))[0][0];
  try {
    for (const arquivo of await readdir(origem)) {
      if (arquivo < '0007') await copyFile(join(origem, arquivo), join(anteriores, arquivo));
      if (arquivo < '0008') await copyFile(join(origem, arquivo), join(migracoes, arquivo));
    }
    expect(await migrateUp(pool, anteriores)).toBe(6);
    const { arte, ...antiga } = config as { arte: { palavras: { palavra: string }[] } };
    const datas = 'UTC_TIMESTAMP(), UTC_TIMESTAMP()';
    await pool.query(`INSERT INTO tb_tenant (id, name, slug, created_at, updated_at) VALUES
      (1, 'Setes', 'setes', ${datas}), (2, 'Outro', 'outro', ${datas})`);
    await pool.query(`INSERT INTO tb_tenant_config (tb_tenant_id, version, config_json, created_at, updated_at)
      VALUES (1, 1, ?, ${datas}), (2, 1, ?, ${datas})`, [JSON.stringify(antiga), JSON.stringify(antiga)]);
    await pool.query(`INSERT INTO tb_channel_link (tb_tenant_id, id, channel, created_at, updated_at)
      VALUES (1, 1, 'telegram', ${datas})`);
    await pool.query(`INSERT INTO tb_idea (tb_tenant_id, id, origin, author_link_id, type, status, merged_tb_idea_id, created_at, updated_at)
      VALUES (1, 1, 'telegram', 1, 'texto', 'em_pauta', NULL, ${datas}), (1, 2, 'telegram', 1, 'audio', 'usada', 1, ${datas})`);
    await pool.query(`INSERT INTO tb_post (tb_tenant_id, id, week, day, format, series, theme, script_json, caption, created_at, updated_at)
      VALUES (1, 1, '2026-W44', 'quarta', 'carrossel', 'nota_sem_susto', 'Tema', '{"slides":[]}', 'Antes', ${datas})`);
    await pool.query(`INSERT INTO tb_post_has_idea (tb_tenant_id, post_id, idea_id, created_at, updated_at) VALUES (1, 1, 1, ${datas})`);
    await pool.query(`INSERT INTO tb_idea_proposal (tb_tenant_id, idea_id, status, chosen_option, approver_link_id, created_at, updated_at)
      VALUES (1, 1, 'aprovada', 'A', 1, ${datas})`);
    const roteiro = { gancho: 'Nota sem susto', destaque: 'sem susto', pergunta: 'Quer ver?', legenda: 'Mande NOTA no direct.',
      pilar: 'fiscal', serie: 'Nota sem susto', palavra: 'NOTA' };
    await pool.query(`INSERT INTO tb_idea_carousel (tb_tenant_id, idea_id, version, status, script_json, decided_by)
      VALUES (1, 1, 3, 'aprovada', ?, 1)`, [JSON.stringify(roteiro)]);

    // Dado fora do domínio e referência órfã: a migração recusa antes de alterar qualquer tabela.
    for (const [estragar, consertar] of [
      ["UPDATE tb_idea SET status = 'Usada' WHERE id = 2", "UPDATE tb_idea SET status = 'usada' WHERE id = 2"],
      ['UPDATE tb_idea SET author_link_id = 9 WHERE id = 2', 'UPDATE tb_idea SET author_link_id = 1 WHERE id = 2']
    ] as const) {
      await pool.query(estragar);
      await expect(migrateUp(pool, migracoes)).rejects.toMatchObject({ code: 'ER_CHECK_CONSTRAINT_VIOLATED' });
      expect(await linha('SELECT author_link_id, merged_tb_idea_id FROM tb_idea WHERE id = 1')).toBeDefined();
      await pool.query(consertar);
    }

    expect(await migrateUp(pool, migracoes)).toBe(1);
    expect(await linha('SELECT tb_channel_link_author_id AS autor, tb_idea_merged_id AS mesclada FROM tb_idea WHERE id = 2'))
      .toEqual({ autor: 1, mesclada: 1 });
    expect(await linha('SELECT tb_channel_link_decider_id AS autor, version FROM tb_idea_carousel')).toEqual({ autor: 1, version: 3 });
    expect(await linha('SELECT tb_channel_link_approver_id AS autor FROM tb_idea_proposal')).toEqual({ autor: 1 });
    expect(await linha('SELECT caption, tb_idea_carousel_version AS arte FROM tb_post')).toEqual({ caption: 'Antes', arte: null });
    const configs = async () => (await pool.query<RowDataPacket[]>(
      "SELECT config_json->'$.arte' AS arte FROM tb_tenant_config ORDER BY tb_tenant_id"))[0].map((row) => row.arte);
    // A palavra VAULT só entra na 0011; a 0007 grava as que existiam na época.
    expect(await configs()).toEqual([{ ...arte, palavras: arte.palavras.filter((p) => p.palavra !== 'VAULT') }, null]);

    await pool.query(`UPDATE tb_post SET script_json = NULL, caption = NULL, keyword = NULL,
      tb_idea_carousel_idea_id = 1, tb_idea_carousel_version = 3`);
    expect(await migrateDown(pool, migracoes)).toBe(1);
    expect(await linha('SELECT script_json, caption, keyword FROM tb_post')).toEqual({
      caption: roteiro.legenda, keyword: 'NOTA', script_json: { slides: [
        { titulo: roteiro.gancho, corpo: roteiro.destaque }, { titulo: roteiro.pergunta, corpo: 'NOTA' }] }
    });
    expect(await linha('SELECT decided_by FROM tb_idea_carousel')).toEqual({ decided_by: 1 });
    expect(await configs()).toEqual([null, null]);
    expect(await migrateUp(pool, migracoes)).toBe(1);
    expect(await migrateDown(pool, migracoes, true)).toBe(7);

    // A 0009 leva à Setes já cadastrada o mesmo calendário do seed, sem tocar nos outros clientes.
    await migrateUp(pool, migracoes);
    await pool.query(`INSERT INTO tb_tenant (id, name, slug, created_at, updated_at) VALUES
      (1, 'Setes', 'setes', ${datas}), (2, 'Outro', 'outro', ${datas})`);
    await pool.query(`INSERT INTO tb_tenant_config (tb_tenant_id, version, config_json, created_at, updated_at)
      VALUES (1, 1, ?, ${datas}), (2, 1, ?, ${datas})`, Array(2).fill(JSON.stringify({ ...config, calendario: undefined, agenda: undefined })));
    const agendas = async () => (await pool.query<RowDataPacket[]>(
      "SELECT config_json->'$.agenda' AS agenda FROM tb_tenant_config ORDER BY tb_tenant_id"))[0].map((row) => row.agenda);
    const calendarios = async () => (await pool.query<RowDataPacket[]>(
      "SELECT config_json->'$.calendario' AS temas FROM tb_tenant_config ORDER BY tb_tenant_id"))[0].map((row) => row.temas);
    expect(await migrateUp(pool, origem)).toBe(4);
    // A 0011 acrescenta a série da Setes uma vez, sem mexer no que já havia, e a descida a retira.
    const series = async () => (await pool.query<RowDataPacket[]>(
      `SELECT JSON_LENGTH(config_json->'$.series') AS series, JSON_LENGTH(config_json->'$.palavras_chave') AS palavras,
        JSON_LENGTH(config_json->'$.arte.palavras') AS arte FROM tb_tenant_config ORDER BY tb_tenant_id`))[0];
    const completa = { series: 10, palavras: 7, arte: 10 };
    expect(await series()).toEqual([completa, completa]);
    expect(await migrateDown(pool, origem)).toBe(1);
    expect(await series()).toEqual([{ series: 9, palavras: 6, arte: 9 }, completa]);
    expect(await migrateUp(pool, origem)).toBe(1);
    expect(await series()).toEqual([completa, completa]);
    expect(await migrateDown(pool, origem)).toBe(1);
    expect(await agendas()).toEqual([(config as { agenda: unknown }).agenda, null]);
    expect(await calendarios()).toEqual([(config as { calendario: unknown }).calendario, null]);
    // A descida da 0010 devolve a semana e o dia de montagem anteriores, só para a Setes.
    expect(await migrateDown(pool, origem)).toBe(1);
    expect(await agendas()).toEqual([null, null]);
    expect(await linha("SELECT config_json->>'$.horarios.montar_semana.dia' AS dia, config_json->'$.semana_padrao[0].formatos' AS formatos FROM tb_tenant_config WHERE tb_tenant_id = 1"))
      .toEqual({ dia: 'quinta', formatos: ['reel'] });
    expect(await migrateDown(pool, origem)).toBe(1);
    expect(await calendarios()).toEqual([null, null]);
    expect(await migrateDown(pool, origem, true)).toBe(8);
  } finally {
    await rm(anteriores, { recursive: true, force: true });
    await rm(migracoes, { recursive: true, force: true });
  }
}
