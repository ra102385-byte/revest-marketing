import { pgTable, serial, text, timestamp, integer, index, jsonb } from "drizzle-orm/pg-core";

/** Veículos da frota. */
export const vehicles = pgTable("vehicles", {
  id: serial().primaryKey(),
  plate: text().notNull().unique(),
  model: text().notNull(),
  unit: text().notNull().default(""),
  driver: text().notNull().default(""),
  notes: text().notNull().default(""),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * Vistorias da plotagem. Cada vistoria registra o estado da plotagem
 * em uma data, com várias fotos. O estado atual do veículo é o da vistoria mais recente.
 * condition: otimo | bom | regular | danificado | sem_plotagem
 */
export const inspections = pgTable(
  "inspections",
  {
    id: serial().primaryKey(),
    vehicleId: integer("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    condition: text().notNull(),
    inspector: text().notNull().default(""),
    notes: text().notNull().default(""),
    inspectedAt: timestamp("inspected_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("inspections_vehicle_idx").on(t.vehicleId)],
);

/** Fotos de uma vistoria. O arquivo fica no Netlify Blobs (store "wrap-photos"), referenciado por blobKey. */
/**
 * Fotos "base" do veículo (cadastro), separadas das fotos de vistoria. A capa do veículo é a primeira por
 * (sort_order, id). Arquivo no Netlify Blobs (store "wrap-photos", prefixo "vehicle-photos/").
 */
export const vehiclePhotos = pgTable(
  "vehicle_photos",
  {
    id: serial().primaryKey(),
    vehicleId: integer("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade" }),
    blobKey: text("blob_key").notNull(),
    contentType: text("content_type").notNull().default("image/jpeg"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("vehicle_photos_vehicle_idx").on(t.vehicleId)],
);

export const photos = pgTable(
  "photos",
  {
    id: serial().primaryKey(),
    inspectionId: integer("inspection_id")
      .notNull()
      .references(() => inspections.id, { onDelete: "cascade" }),
    blobKey: text("blob_key").notNull(),
    angle: text().notNull().default("outro"),
    contentType: text("content_type").notNull().default("image/jpeg"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("photos_inspection_idx").on(t.inspectionId)],
);

/**
 * Itens de estoque. A tabela atende todas as abas de inventário, separadas pela coluna `section`.
 * section: materiais | brindes | ferramentas | estruturas | consumiveis | comunicacao_visual
 * category: inflavel | tenda | lona | banner | display | painel_rodoviario | outro
 *   (só materiais e comunicacao_visual usam categorias; nas demais fica "outro")
 * condition: otimo | bom | regular | danificado
 */
export const materials = pgTable(
  "materials",
  {
    id: serial().primaryKey(),
    section: text().notNull().default("materiais"),
    name: text().notNull(),
    category: text().notNull().default("outro"),
    condition: text().notNull().default("bom"),
    quantity: integer().notNull().default(1),
    location: text().notNull().default(""),
    notes: text().notNull().default(""),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("materials_section_idx").on(t.section)],
);

/** Fotos de um material. O arquivo fica no Netlify Blobs (store "wrap-photos", prefixo "materials/"). */
export const materialPhotos = pgTable(
  "material_photos",
  {
    id: serial().primaryKey(),
    materialId: integer("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    blobKey: text("blob_key").notNull(),
    contentType: text("content_type").notNull().default("image/jpeg"),
    /** A capa do item é a primeira foto por (sort_order, id). "Definir como capa" usa um valor menor que o mínimo. */
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("material_photos_material_idx").on(t.materialId)],
);

/**
 * Vistorias de itens de inventário (hoje: Comunicação visual — lonas e painéis, que ficam expostos
 * como a plotagem dos veículos). O estado atual do item é o da vistoria mais recente.
 * condition: otimo | bom | regular | danificado
 */
export const materialInspections = pgTable(
  "material_inspections",
  {
    id: serial().primaryKey(),
    materialId: integer("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    condition: text().notNull(),
    inspector: text().notNull().default(""),
    notes: text().notNull().default(""),
    inspectedAt: timestamp("inspected_at").defaultNow().notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("material_inspections_material_idx").on(t.materialId)],
);

/** Fotos de uma vistoria de item. O arquivo fica no Netlify Blobs (store "wrap-photos", prefixo "material-inspections/"). */
export const materialInspectionPhotos = pgTable(
  "material_inspection_photos",
  {
    id: serial().primaryKey(),
    inspectionId: integer("inspection_id")
      .notNull()
      .references(() => materialInspections.id, { onDelete: "cascade" }),
    blobKey: text("blob_key").notNull(),
    contentType: text("content_type").notNull().default("image/jpeg"),
    /** Onde fica a lona (ex.: "Quadra 1, Entrada"); vira a legenda da foto na galeria da vistoria. */
    locationNote: text("location_note").notNull().default(""),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("material_inspection_photos_inspection_idx").on(t.inspectionId)],
);

/**
 * Movimentações de entrada/saída do estoque (materiais, brindes e consumíveis).
 * type: entrada | saida. balance_after guarda o saldo depois da movimentação.
 * source: app (usuário logado) | qr (retirada pelo QR Code, sem login).
 */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: serial().primaryKey(),
    materialId: integer("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    type: text().notNull(),
    quantity: integer().notNull(),
    balanceAfter: integer("balance_after").notNull(),
    person: text().notNull().default(""),
    notes: text().notNull().default(""),
    source: text().notNull().default("app"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("stock_movements_material_idx").on(t.materialId)],
);

/**
 * Reservas de Materiais de MKT para eventos do calendário. A reserva já deduz a quantidade do estoque
 * (saída); o estoque só volta com a confirmação manual de retorno (entrada).
 * status: reservado | devolvido. Datas em texto ISO (AAAA-MM-DD), como as atividades.
 * "Precisa retornar" = status reservado e end_date anterior a hoje.
 * activity_id vira NULL se o evento for excluído; event_title guarda o nome para o histórico.
 */
export const materialReservations = pgTable(
  "material_reservations",
  {
    id: serial().primaryKey(),
    materialId: integer("material_id")
      .notNull()
      .references(() => materials.id, { onDelete: "cascade" }),
    activityId: integer("activity_id").references(() => activities.id, { onDelete: "set null" }),
    eventTitle: text("event_title").notNull().default(""),
    quantity: integer().notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date").notNull(),
    status: text().notNull().default("reservado"),
    reservedBy: text("reserved_by").notNull().default(""),
    returnedBy: text("returned_by").notNull().default(""),
    returnedAt: timestamp("returned_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("material_reservations_material_idx").on(t.materialId), index("material_reservations_activity_idx").on(t.activityId)],
);

/** Usuários com acesso ao sistema. A senha fica como hash scrypt. */
export const users = pgTable("users", {
  id: serial().primaryKey(),
  name: text().notNull(),
  username: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** Configurações internas (ex.: segredo usado para assinar a sessão de login). */
export const appSettings = pgTable("app_settings", {
  key: text().primaryKey(),
  value: text().notNull(),
});

/** Tipos de atividade do calendário (nome + cor). */
export const activityTypes = pgTable("activity_types", {
  id: serial().primaryKey(),
  name: text().notNull(),
  color: text().notNull().default("#3b82f6"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * Atividades do calendário. As datas são texto ISO (AAAA-MM-DD) para não sofrerem com fuso horário.
 * recurrence: none | daily | weekdays | weekly | biweekly | monthly | yearly (aniversários de cidades repetem todo ano).
 * repeat_until: última data (AAAA-MM-DD) em que a repetição ainda vale; NULL = sem fim. Não vale para yearly.
 * done_dates: datas (AAAA-MM-DD) das ocorrências marcadas como concluídas.
 */
export const activities = pgTable(
  "activities",
  {
    id: serial().primaryKey(),
    title: text().notNull(),
    typeId: integer("type_id")
      .notNull()
      .references(() => activityTypes.id),
    date: text().notNull(),
    endDate: text("end_date"),
    recurrence: text().notNull().default("none"),
    repeatUntil: text("repeat_until"),
    stores: text().array().notNull().default([]),
    responsibles: text().array().notNull().default([]),
    notes: text().notNull().default(""),
    doneDates: text("done_dates").array().notNull().default([]),
    createdBy: text("created_by").notNull().default(""),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (t) => [index("activities_date_idx").on(t.date), index("activities_type_idx").on(t.typeId)],
);

/**
 * Histórico de alterações do calendário.
 * action: criou | editou | excluiu | importou. entity: atividade | tipo.
 * changes: lista de { field, from, to } já formatada para exibição.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: serial().primaryKey(),
    userId: integer("user_id"),
    userName: text("user_name").notNull(),
    action: text().notNull(),
    entity: text().notNull(),
    entityName: text("entity_name").notNull().default(""),
    changes: jsonb().notNull().default([]),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [index("audit_log_created_idx").on(t.createdAt)],
);
