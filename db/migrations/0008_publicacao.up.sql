-- Publicação no Instagram: o pedido de pôr no ar uma versão aprovada da arte nasce do toque do aprovador.
ALTER TABLE tb_connection
  ADD CONSTRAINT ck_connection_status CHECK (`status` COLLATE utf8mb4_0900_bin IN ('ativa', 'invalida'));
-- A chave é a própria versão da arte: a mesma versão nunca tem dois pedidos.
-- container_id é o envio preparado no Instagram. Ele permite perguntar se o post já saiu antes de tentar de novo.
CREATE TABLE tb_idea_carousel_publication (
  tb_tenant_id INT NOT NULL,
  tb_idea_carousel_idea_id INT NOT NULL,
  tb_idea_carousel_version INT NOT NULL,
  attempt INT NOT NULL DEFAULT 1,
  status VARCHAR(12) NOT NULL DEFAULT 'pendente',
  failure VARCHAR(15) NULL,
  container_id VARCHAR(40) NULL,
  ig_media_id VARCHAR(40) NULL,
  permalink VARCHAR(255) NULL,
  tb_channel_link_requester_id INT NOT NULL,
  published_at DATETIME NULL,
  notified_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  deleted CHAR(1) NOT NULL DEFAULT 'N',
  PRIMARY KEY (tb_tenant_id, tb_idea_carousel_idea_id, tb_idea_carousel_version),
  KEY ix_carousel_publication_status (tb_tenant_id, status, deleted),
  KEY ix_carousel_publication_requester (tb_tenant_id, tb_channel_link_requester_id),
  CONSTRAINT fk_carousel_publication_tenant FOREIGN KEY (tb_tenant_id) REFERENCES tb_tenant (id),
  CONSTRAINT fk_carousel_publication_carousel FOREIGN KEY (tb_tenant_id, tb_idea_carousel_idea_id, tb_idea_carousel_version)
    REFERENCES tb_idea_carousel (tb_tenant_id, tb_idea_id, version),
  CONSTRAINT fk_carousel_publication_requester FOREIGN KEY (tb_tenant_id, tb_channel_link_requester_id)
    REFERENCES tb_channel_link (tb_tenant_id, id),
  CONSTRAINT ck_carousel_publication_status CHECK (`status` COLLATE utf8mb4_0900_bin IN ('pendente', 'publicada', 'falhou')),
  CONSTRAINT ck_carousel_publication_failure CHECK (`failure` COLLATE utf8mb4_0900_bin IN
    ('autorizacao', 'limite', 'imagem', 'ideia', 'configuracao', 'instagram')),
  CONSTRAINT ck_carousel_publication_flags CHECK (`deleted` COLLATE utf8mb4_0900_bin IN ('S', 'N'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
