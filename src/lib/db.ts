/**
 * db.ts — Schema do banco local IndexedDB via Dexie.js
 * 
 * Armazena dados offline para sincronização com o Supabase.
 * Cada tabela operacional inclui campos de controle: syncStatus, updatedAt, version.
 */
import Dexie, { type EntityTable } from 'dexie';
import type { Alocacao } from '../contexts/AuthContext';
import type { EtapaEnsino, FaseEnsino, ModalidadeEnsino, RegraAvaliacao, SerieAno } from '../utils/regrasEnsino';

// ============================================================
// Tipos das entidades locais
// ============================================================

export type SyncStatus = 'pending' | 'synced' | 'error';
export type QueueOperation = 'INSERT' | 'UPDATE' | 'UPSERT' | 'DELETE';
export type QueueStatus = 'pending' | 'processing' | 'done' | 'error';

/** Turma cacheada localmente */
export interface LocalTurma {
  id: string;
  nome: string;
  turno: string;
  ensino?: string;
  ano_letivo?: string;
  ano_encerrado?: boolean;
  etapa_id?: string;
  modalidade_id?: string;
  regra_avaliacao_id?: string;
  calendario_id?: string | null;
  regime_multisseriado?: boolean;
  escola_id?: string;
  escola_nome?: string;
  syncStatus: SyncStatus;
  updatedAt: string;
}

export interface LocalAnoLetivo {
  ano: string;
  status: 'ABERTO' | 'EM_ENCERRAMENTO' | 'ENCERRADO';
  encerrado_em?: string | null;
  perfis_edicao_liberada?: string[];
  updatedAt?: string;
}

export type LocalEtapaEnsino = EtapaEnsino & { updatedAt?: string };
export type LocalFaseEnsino = FaseEnsino & { updatedAt?: string };
export type LocalSerieAno = SerieAno & { updatedAt?: string };
export type LocalModalidadeEnsino = ModalidadeEnsino & { updatedAt?: string };
export type LocalRegraAvaliacao = RegraAvaliacao & { updatedAt?: string };

export interface LocalOfertaEscola {
  id: string;
  rede_id?: string | null;
  escola_id: string;
  etapa_id: string;
  fase_id?: string | null;
  modalidade_id: string;
  jornada: 'PARCIAL' | 'INTEGRAL' | 'MISTA';
  organizacao_pedagogica: 'SERIADA' | 'MULTISSERIADA' | 'CICLOS' | 'ALTERNANCIA' | 'EJA';
  permite_multisseriada: boolean;
  alternancia: boolean;
  calendario_diferenciado: boolean;
  ativa: boolean;
  updatedAt?: string;
}

export interface LocalTurmaSerieAno {
  id: string;
  turma_id: string;
  serie_ano_id: string;
  updatedAt?: string;
}

export interface LocalCalendarioLetivo {
  id: string;
  rede_id?: string | null;
  nome: string;
  ano_letivo: string;
  escola_id?: string | null;
  modalidade_id?: string | null;
  ativo: boolean;
  padrao: boolean;
  created_at?: string;
  updatedAt?: string;
}

export interface LocalCalendarioPeriodo {
  id: string;
  calendario_id: string;
  codigo: string;
  nome: string;
  tipo: 'bimestre' | 'trimestre' | 'semestre' | 'unico' | 'recuperacao';
  ordem: number;
  data_inicio: string;
  data_fim: string;
  updatedAt?: string;
}

export interface LocalParecer {
  localId?: number;
  ownerUserId?: string;
  id?: string;
  turma_id: string;
  aluno_id: string;
  periodo: string;
  disciplina: string;
  texto_parecer: string;
  campos_experiencia: string[];
  autor_id?: string | null;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
}

/** Aluno cacheado localmente */
export interface LocalAluno {
  id: string;
  nome: string;
  cpf?: string;
  matricula?: string;
  status?: string;
  turma_id: string;
  telefone?: string;
  endereco?: string;
  nome_responsavel?: string;
  /** Q2 FIX: escola_id adicionado para permitir isolamento por escola no modo offline */
  escola_id?: string;
  syncStatus: SyncStatus;
  updatedAt: string;
}

/** Frequência (operação diária) */
export interface LocalFrequencia {
  localId?: number;
  ownerUserId?: string;
  serverId?: string;
  turma_id: string;
  aluno_id: string;
  data: string;
  tempo: string;
  status: string;
  participacao: string;
  disciplina: string;
  historico?: {
    em: string;
    statusAnterior: string | null;
    statusNovo: string | null;
    participacaoAnterior: string | null;
    participacaoNova: string | null;
  }[];
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
  version: number;
  serverRevision?: number;
}

/** Conteúdo ministrado (operação diária) */
export interface LocalAnotacao {
  localId?: number;
  ownerUserId?: string;
  id?: string;
  turma_id: string;
  data: string;
  tempo: string;
  disciplina: string;
  texto: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
  version: number;
  serverRevision?: number;
}

export interface LocalConteudo {
  localId?: number;
  ownerUserId?: string;
  serverId?: string;
  turma_id: string;
  data: string;
  tempo: string;
  objetos: string[];
  habilidades: string[];
  descricao: string;
  disciplina: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
  version: number;
  serverRevision?: number;
}

/** Avaliação */
export interface LocalAvaliacao {
  localId?: number;
  ownerUserId?: string;
  serverId?: string;
  id?: string; // server ID when synced
  // FIX C4: ID temporário gerado pela UI (ex: temp_<Date.now>) que deve viajar
  // com o registro local para que notas pendentes referenciando-o sejam
  // resolvidas após a sincronização da avaliação.
  clientTempId?: string;
  turma_id: string;
  tipo: string;
  data: string;
  instrumento: string;
  objetos: Array<{ objeto: string; unidade: string }>;
  bimestre: string;
  valor_maximo: number;
  disciplina: string;
  parent_id?: string | number;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
  version: number;
  serverRevision?: number;
}

/** Nota */
export interface LocalNota {
  localId?: number;
  ownerUserId?: string;
  serverId?: string;
  avaliacao_id: string;
  aluno_id: string;
  valor: number;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
  version: number;
  serverRevision?: number;
}

/** Horário do professor (somente leitura/cache) */
export interface LocalHorario {
  localId?: number;
  turma_id: string;
  dia_semana: number;
  tempo_ordem: number;
  componente: string;
  tipo_grade?: 'REGULAR' | 'RECUPERACAO';
  syncStatus: SyncStatus;
  updatedAt: string;
}

/** Fechamento de bimestre */
export interface LocalFechamento {
  localId?: number;
  ownerUserId?: string;
  serverId?: string;
  turma_id: string;
  disciplina: string;
  bimestre: string;
  status: string;
  reaberto_ate?: string | null;
  usuario_fechamento_id?: string;
  syncStatus: SyncStatus;
  createdAt: string;
  updatedAt: string;
  version: number;
  serverRevision?: number;
}

/** Unidade curricular cacheada para consulta BNCC offline (somente leitura). */
export interface LocalCurriculoUnidade {
  id: string;
  modalidade: string;
  ano: string;
  bimestre: string;
  disciplina: string;
  nome: string;
  objetos: Array<{ id?: string; unidade_id?: string; descricao: string }>;
  habilidades: Array<{ id?: string; unidade_id?: string; codigo: string }>;
  updatedAt: string;
}
/** Fila de sincronização */
export interface SyncQueueItem {
  ownerUserId?: string;
  operationId?: string;
  attempted?: boolean;
  requestPayload?: string;
  id?: number;
  table: string;
  operation: QueueOperation;
  payload: string; // JSON stringified
  status: QueueStatus;
  createdAt: string;
  updatedAt: string;
  retryCount: number;
  lastError?: string;
  localId?: number; // referência ao registro local
  hash: string; // hash para deduplicação
  retryAfter?: string; // timestamp ISO de quando o item pode ser retentado
}

/** Log de sincronização */
export interface SyncLogEntry {
  id?: number;
  timestamp: string;
  table: string;
  operation: QueueOperation;
  status: 'success' | 'error' | 'conflict';
  details?: string;
  localId?: number;
  serverId?: string;
}

/** Salt de criptografia por usuário */
export interface LocalUserSalt {
  userId: string;
  salt: string;
  cryptoKey?: CryptoKey;
}

/** Usuário cacheado (para acesso offline) */
export interface CachedUser {
  id: string;
  name: string;
  email: string;
  role: string;
  title: string;
  escola_id?: string;
  rede_id?: string | null;
  cachedAt: string;
  alocacoes?: Alocacao[];
  professorDisciplinas?: string;
}

/** Arquivo offline */
export interface LocalFile {
  localId?: number;
  ownerUserId?: string;
  blob: Blob;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  relatedTable?: string;
  relatedId?: string;
  syncStatus: SyncStatus;
  createdAt: string;
}

// ============================================================
// Database Class
// ============================================================

export class DCDigitalDB extends Dexie {
  turmas!: EntityTable<LocalTurma, 'id'>;
  alunos!: EntityTable<LocalAluno, 'id'>;
  frequencias!: EntityTable<LocalFrequencia, 'localId'>;
  conteudos!: EntityTable<LocalConteudo, 'localId'>;
  anotacoes!: EntityTable<LocalAnotacao, 'localId'>;
  avaliacoes!: EntityTable<LocalAvaliacao, 'localId'>;
  notas!: EntityTable<LocalNota, 'localId'>;
  horarios!: EntityTable<LocalHorario, 'localId'>;
  fechamentos!: EntityTable<LocalFechamento, 'localId'>;
  curriculos!: EntityTable<LocalCurriculoUnidade, 'id'>;
  etapas_ensino!: EntityTable<LocalEtapaEnsino, 'id'>;
  fases_ensino!: EntityTable<LocalFaseEnsino, 'id'>;
  series_anos!: EntityTable<LocalSerieAno, 'id'>;
  modalidades_ensino!: EntityTable<LocalModalidadeEnsino, 'id'>;
  ofertas_escola!: EntityTable<LocalOfertaEscola, 'id'>;
  turma_series_anos!: EntityTable<LocalTurmaSerieAno, 'id'>;
  regras_avaliacao!: EntityTable<LocalRegraAvaliacao, 'id'>;
  calendarios_letivos!: EntityTable<LocalCalendarioLetivo, 'id'>;
  calendario_periodos!: EntityTable<LocalCalendarioPeriodo, 'id'>;
  pareceres_descritivos!: EntityTable<LocalParecer, 'localId'>;
  anos_letivos!: EntityTable<LocalAnoLetivo, 'ano'>;
  syncQueue!: EntityTable<SyncQueueItem, 'id'>;
  syncLogs!: EntityTable<SyncLogEntry, 'id'>;
  cachedUsers!: EntityTable<CachedUser, 'id'>;
  files!: EntityTable<LocalFile, 'localId'>;
  userSalts!: EntityTable<LocalUserSalt, 'userId'>;

  constructor() {
    super('DCDigitalDB');

    this.version(1).stores({
      // Dados operacionais
      turmas:      'id, escola_id',
      alunos:      'id, turma_id, syncStatus',
      frequencias: '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus',
      conteudos:   '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus',
      avaliacoes:  '++localId, turma_id, disciplina, syncStatus, id',
      notas:       '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus',
      horarios:    '++localId, turma_id',
      fechamentos: '++localId, [turma_id+disciplina+bimestre], syncStatus',

      // Sistema
      syncQueue:   '++id, table, status, createdAt, hash',
      syncLogs:    '++id, timestamp, table, status',
      cachedUsers: 'id',
      files:       '++localId, syncStatus, relatedTable, relatedId',
    });

    this.version(2).stores({
      // Dados operacionais
      turmas:      'id, escola_id',
      alunos:      'id, turma_id, syncStatus',
      frequencias: '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus',
      conteudos:   '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus',
      avaliacoes:  '++localId, turma_id, disciplina, syncStatus, id',
      notas:       '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus',
      horarios:    '++localId, turma_id',
      fechamentos: '++localId, [turma_id+disciplina+bimestre], syncStatus',

      // Sistema
      syncQueue:   '++id, table, status, createdAt, hash',
      syncLogs:    '++id, timestamp, table, status',
      cachedUsers: 'id',
      files:       '++localId, syncStatus, relatedTable, relatedId',
      userSalts:   'userId',
    });

    // FIX #17: Adicionar índice updatedAt para limpeza eficiente de dados antigos
    // Permite range queries em vez de iteração JavaScript completa
    this.version(3).stores({
      // Dados operacionais — adicionar índice updatedAt
      turmas:      'id, escola_id',
      alunos:      'id, turma_id, syncStatus',
      frequencias: '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt',
      conteudos:   '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt',
      avaliacoes:  '++localId, turma_id, disciplina, syncStatus, id',
      notas:       '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus',
      horarios:    '++localId, turma_id',
      fechamentos: '++localId, [turma_id+disciplina+bimestre], syncStatus',

      // Sistema
      syncQueue:   '++id, table, status, createdAt, hash',
      syncLogs:    '++id, timestamp, table, status',
      cachedUsers: 'id',
      files:       '++localId, syncStatus, relatedTable, relatedId',
      userSalts:   'userId',
    });

    // v4: Adiciona índice composto [syncStatus+updatedAt] em TODAS as tabelas operacionais
    // Permite que clearOldSyncedData faça range queries eficientes via índice
    // em vez de filtrar via JavaScript (padrão anterior)
    this.version(4).stores({
      turmas:      'id, escola_id',
      alunos:      'id, turma_id, syncStatus',
      frequencias: '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      conteudos:   '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      avaliacoes:  '++localId, turma_id, disciplina, syncStatus, id, [syncStatus+updatedAt]',
      notas:       '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus, [syncStatus+updatedAt]',
      horarios:    '++localId, turma_id',
      fechamentos: '++localId, [turma_id+disciplina+bimestre], syncStatus, [syncStatus+updatedAt]',

      syncQueue:   '++id, table, status, createdAt, hash',
      syncLogs:    '++id, timestamp, table, status',
      cachedUsers: 'id',
      files:       '++localId, syncStatus, relatedTable, relatedId',
      userSalts:   'userId',
    });

    // v5: Adiciona índice updatedAt individual em avaliacoes e notas.
    // A v4 tinha [syncStatus+updatedAt] composto, mas sem updatedAt simples,
    // impedindo range queries de limpeza baseadas apenas em data.
    // Alinha esses campos com frequencias e conteudos que já tinham updatedAt individual.
    this.version(5).stores({
      turmas:      'id, escola_id',
      alunos:      'id, turma_id, syncStatus',
      frequencias: '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      conteudos:   '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      avaliacoes:  '++localId, turma_id, disciplina, syncStatus, id, updatedAt, [syncStatus+updatedAt]',
      notas:       '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus, updatedAt, [syncStatus+updatedAt]',
      horarios:    '++localId, turma_id',
      fechamentos: '++localId, [turma_id+disciplina+bimestre], syncStatus, [syncStatus+updatedAt]',

      syncQueue:   '++id, table, status, createdAt, hash',
      syncLogs:    '++id, timestamp, table, status',
      cachedUsers: 'id',
      files:       '++localId, syncStatus, relatedTable, relatedId',
      userSalts:   'userId',
    });
    // v6: Cache somente leitura do currículo BNCC para consulta offline.
    this.version(6).stores({
      turmas:      'id, escola_id',
      alunos:      'id, turma_id, syncStatus',
      frequencias: '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      conteudos:   '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      avaliacoes:  '++localId, turma_id, disciplina, syncStatus, id, updatedAt, [syncStatus+updatedAt]',
      notas:       '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus, updatedAt, [syncStatus+updatedAt]',
      horarios:    '++localId, turma_id',
      fechamentos: '++localId, [turma_id+disciplina+bimestre], syncStatus, [syncStatus+updatedAt]',
      curriculos:  'id, [modalidade+ano+bimestre+disciplina]',

      syncQueue:   '++id, table, status, createdAt, hash',
      syncLogs:    '++id, timestamp, table, status',
      cachedUsers: 'id',
      files:       '++localId, syncStatus, relatedTable, relatedId',
      userSalts:   'userId',
    });

    // v7: Q2 FIX — Adiciona índice escola_id em alunos para permitir filtragem
    // local por escola no modo offline, consistente com o campo escola_id do servidor.
    this.version(7).stores({
      turmas:      'id, escola_id',
      alunos:      'id, turma_id, syncStatus, escola_id',
      frequencias: '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      conteudos:   '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      avaliacoes:  '++localId, turma_id, disciplina, syncStatus, id, updatedAt, [syncStatus+updatedAt]',
      notas:       '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus, updatedAt, [syncStatus+updatedAt]',
      horarios:    '++localId, turma_id',
      fechamentos: '++localId, [turma_id+disciplina+bimestre], syncStatus, [syncStatus+updatedAt]',
      curriculos:  'id, [modalidade+ano+bimestre+disciplina]',

      syncQueue:   '++id, table, status, createdAt, hash',
      syncLogs:    '++id, timestamp, table, status',
      cachedUsers: 'id',
      files:       '++localId, syncStatus, relatedTable, relatedId',
      userSalts:   'userId',
    });
    this.version(8).stores({
      syncQueue: '++id, table, status, createdAt, hash, ownerUserId, operationId',
    }).upgrade(tx => {
      const owner = localStorage.getItem('dc_last_user_id');
      return tx.table('syncQueue').toCollection().modify(item => {
        item.ownerUserId = item.ownerUserId || owner || undefined;
        item.operationId = item.operationId || crypto.randomUUID();
        if (!item.ownerUserId) {
          item.status = 'error';
          item.lastError = '[QUARANTINE] Operação legada sem proprietário identificado. Exporte para revisão.';
        }
      });
    });
    this.version(9).stores({
      turmas:      'id, escola_id',
      alunos:      'id, turma_id, syncStatus, escola_id',
      frequencias: '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      conteudos:   '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      anotacoes:   '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      avaliacoes:  '++localId, turma_id, disciplina, syncStatus, id, updatedAt, [syncStatus+updatedAt]',
      notas:       '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus, updatedAt, [syncStatus+updatedAt]',
      horarios:    '++localId, turma_id',
      fechamentos: '++localId, [turma_id+disciplina+bimestre], syncStatus, [syncStatus+updatedAt]',
      curriculos:  'id, [modalidade+ano+bimestre+disciplina]',
      syncQueue:   '++id, table, status, createdAt, hash, ownerUserId, operationId',
      syncLogs:    '++id, timestamp, table, status',
      cachedUsers: 'id',
      files:       '++localId, syncStatus, relatedTable, relatedId',
      userSalts:   'userId',
    });
    this.version(10).stores({
      turmas:             'id, escola_id',
      alunos:             'id, turma_id, syncStatus, escola_id',
      frequencias:        '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      conteudos:          '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      anotacoes:          '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      avaliacoes:         '++localId, turma_id, disciplina, syncStatus, id, updatedAt, [syncStatus+updatedAt]',
      notas:              '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus, updatedAt, [syncStatus+updatedAt]',
      horarios:           '++localId, turma_id',
      fechamentos:        '++localId, [turma_id+disciplina+bimestre], syncStatus, [syncStatus+updatedAt]',
      curriculos:         'id, [modalidade+ano+bimestre+disciplina]',
      etapas_ensino:      'id, ordem',
      modalidades_ensino: 'id',
      regras_avaliacao:   'id, etapa_id, modalidade_id, [etapa_id+modalidade_id]',
      syncQueue:          '++id, table, status, createdAt, hash, ownerUserId, operationId',
      syncLogs:           '++id, timestamp, table, status',
      cachedUsers:        'id',
      files:              '++localId, syncStatus, relatedTable, relatedId',
      userSalts:          'userId',
    });
    this.version(11).stores({
      turmas:                'id, escola_id',
      alunos:                'id, turma_id, syncStatus, escola_id',
      frequencias:           '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      conteudos:             '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      anotacoes:             '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      avaliacoes:            '++localId, turma_id, disciplina, syncStatus, id, updatedAt, [syncStatus+updatedAt]',
      notas:                 '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus, updatedAt, [syncStatus+updatedAt]',
      horarios:              '++localId, turma_id',
      fechamentos:           '++localId, [turma_id+disciplina+bimestre], syncStatus, [syncStatus+updatedAt]',
      curriculos:            'id, [modalidade+ano+bimestre+disciplina]',
      etapas_ensino:         'id, ordem',
      modalidades_ensino:    'id',
      regras_avaliacao:      'id, etapa_id, modalidade_id, [etapa_id+modalidade_id]',
      calendarios_letivos:   'id, ano_letivo, escola_id, modalidade_id, padrao',
      calendario_periodos:   'id, calendario_id, [calendario_id+codigo], ordem',
      pareceres_descritivos: '++localId, [turma_id+aluno_id+periodo+disciplina], turma_id, aluno_id, syncStatus, updatedAt',
      syncQueue:             '++id, table, status, createdAt, hash, ownerUserId, operationId',
      syncLogs:              '++id, timestamp, table, status',
      cachedUsers:           'id',
      files:                 '++localId, syncStatus, relatedTable, relatedId',
      userSalts:             'userId',
    });
    this.version(12).stores({
      turmas:                'id, escola_id, ano_letivo',
      alunos:                'id, turma_id, syncStatus, escola_id',
      frequencias:           '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      conteudos:             '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      anotacoes:             '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      avaliacoes:            '++localId, turma_id, disciplina, syncStatus, id, updatedAt, [syncStatus+updatedAt]',
      notas:                 '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus, updatedAt, [syncStatus+updatedAt]',
      horarios:              '++localId, turma_id',
      fechamentos:           '++localId, [turma_id+disciplina+bimestre], syncStatus, [syncStatus+updatedAt]',
      curriculos:            'id, [modalidade+ano+bimestre+disciplina]',
      etapas_ensino:         'id, ordem',
      modalidades_ensino:    'id',
      regras_avaliacao:      'id, etapa_id, modalidade_id, [etapa_id+modalidade_id]',
      calendarios_letivos:   'id, ano_letivo, escola_id, modalidade_id, padrao',
      calendario_periodos:   'id, calendario_id, [calendario_id+codigo], ordem',
      pareceres_descritivos: '++localId, [turma_id+aluno_id+periodo+disciplina], turma_id, aluno_id, syncStatus, updatedAt',
      anos_letivos:          'ano, status',
      syncQueue:             '++id, table, status, createdAt, hash, ownerUserId, operationId',
      syncLogs:              '++id, timestamp, table, status',
      cachedUsers:           'id',
      files:                 '++localId, syncStatus, relatedTable, relatedId',
      userSalts:             'userId',
    });
    // v13: Novos catalogos pedagogicos (fases, series/anos, ofertas_escola, turma_series_anos)
    // e indices de rede_id para isolamento multi-tenant no cache offline.
    this.version(13).stores({
      turmas:                'id, escola_id, ano_letivo',
      alunos:                'id, turma_id, syncStatus, escola_id',
      frequencias:           '++localId, [turma_id+aluno_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      conteudos:             '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      anotacoes:             '++localId, [turma_id+data+tempo+disciplina], turma_id, syncStatus, updatedAt, [syncStatus+updatedAt]',
      avaliacoes:            '++localId, turma_id, disciplina, syncStatus, id, updatedAt, [syncStatus+updatedAt]',
      notas:                 '++localId, avaliacao_id, [avaliacao_id+aluno_id], syncStatus, updatedAt, [syncStatus+updatedAt]',
      horarios:              '++localId, turma_id',
      fechamentos:           '++localId, [turma_id+disciplina+bimestre], syncStatus, [syncStatus+updatedAt]',
      curriculos:            'id, [modalidade+ano+bimestre+disciplina]',
      etapas_ensino:         'id, ordem',
      fases_ensino:          'id, etapa_id, ordem',
      series_anos:           'id, etapa_id, fase_id, ordem',
      modalidades_ensino:    'id',
      ofertas_escola:        'id, rede_id, escola_id, etapa_id, modalidade_id, ativa',
      turma_series_anos:     'id, turma_id, serie_ano_id',
      regras_avaliacao:      'id, rede_id, etapa_id, modalidade_id, [etapa_id+modalidade_id]',
      calendarios_letivos:   'id, rede_id, ano_letivo, escola_id, modalidade_id, padrao',
      calendario_periodos:   'id, calendario_id, [calendario_id+codigo], ordem',
      pareceres_descritivos: '++localId, [turma_id+aluno_id+periodo+disciplina], turma_id, aluno_id, syncStatus, updatedAt',
      anos_letivos:          'ano, status',
      syncQueue:             '++id, table, status, createdAt, hash, ownerUserId, operationId',
      syncLogs:              '++id, timestamp, table, status',
      cachedUsers:           'id',
      files:                 '++localId, syncStatus, relatedTable, relatedId',
      userSalts:             'userId',
    });
  }
}

// Singleton
export const db = new DCDigitalDB();

// ============================================================
// Helpers
// ============================================================

/**
 * Acesso tipado a tabelas operacionais do banco.
 * Elimina type assertions perigosas como `(db as unknown as Record<...>)[name]`.
 */
type OperationalTableName = 'frequencias' | 'conteudos' | 'anotacoes' | 'avaliacoes' | 'notas' | 'fechamentos';
type OperationalTable = typeof db.frequencias | typeof db.conteudos | typeof db.anotacoes | typeof db.avaliacoes | typeof db.notas | typeof db.fechamentos;

const OPERATIONAL_TABLES: Record<OperationalTableName, () => OperationalTable> = {
  frequencias: () => db.frequencias,
  conteudos:   () => db.conteudos,
  anotacoes:   () => db.anotacoes,
  avaliacoes:  () => db.avaliacoes,
  notas:       () => db.notas,
  fechamentos: () => db.fechamentos,
};

/**
 * Retorna a tabela operacional pelo nome, de forma tipada e segura.
 * Retorna undefined para nomes desconhecidos.
 */
export function getOperationalTable(name: string): OperationalTable | undefined {
  const getter = OPERATIONAL_TABLES[name as OperationalTableName];
  return getter ? getter() : undefined;
}

/** Lista de nomes de tabelas operacionais (para iteração segura) */
export const OPERATIONAL_TABLE_NAMES: OperationalTableName[] = ['frequencias', 'conteudos', 'anotacoes', 'avaliacoes', 'notas', 'fechamentos'];

/** Gera timestamp ISO atual */
export const now = (): string => new Date().toISOString();

/** Gera um hash SHA-256 truncado para deduplicação de operações na fila */
export async function hashOperation(
  table: string,
  operation: QueueOperation,
  payload: Record<string, unknown>,
  discriminator?: string | number
): Promise<string> {
  // Usa as chaves mais relevantes para cada tabela
  const keyFields: Record<string, string[]> = {
    frequencias: ['turma_id', 'aluno_id', 'data', 'tempo', 'disciplina'],
    conteudos: ['turma_id', 'data', 'tempo', 'disciplina'],
    anotacoes: ['id'],
    avaliacoes: ['id', 'parent_id', 'turma_id', 'disciplina', 'data', 'tipo'],
    notas: ['avaliacao_id', 'aluno_id'],
    fechamentos: ['turma_id', 'disciplina', 'bimestre'],
    security_logs: ['user_id', 'action', 'created_at', 'entity_id'],
  };

  // FIX C3: Operações em lote ({ records: [...] }) eram hasheadas pelas chaves
  // de topo (ausentes no payload), então TODOS os lotes de frequencias e notas
  // colidiam no mesmo hash e a fila substituía um lote pelo outro — o primeiro
  // nunca era sincronizado e acabava sendo purgado como "synced".
  // Agora o hash é calculado sobre os registros normalizados e ordenados.
  if (Array.isArray(payload.records)) {
    const fields = keyFields[table] || [];
    const recordsKey = payload.records
      .map((r: Record<string, unknown>) => fields.map(f => r?.[f] ?? '').join('|'))
      .sort()
      .join(';');
    return buildHashKey(`${table}:${operation}:batch:${recordsKey}`);
  }

  const fields = keyFields[table] || Object.keys(payload);
  let key = `${table}:${operation}:${fields.map(f => payload[f] ?? '').join('|')}`;

  // Se houver array de aluno_ids (ex: DELETE em lote de notas)
  if (Array.isArray(payload.aluno_ids)) {
    const sortedAlunos = payload.aluno_ids.map(String).sort().join(',');
    key = `${table}:${operation}:avaliacao:${String(payload.avaliacao_id ?? '')}:aluno_ids:${sortedAlunos}`;
  }

  // FIX C3: DELETEs com id explícito
  if (operation === 'DELETE' && payload.id !== undefined) {
    key = `${table}:DELETE:id:${String(payload.id)}`;
  }

  // FIX C3: INSERTs sem identidade no payload usam o localId como discriminador
  if (operation === 'INSERT' && discriminator !== undefined) {
    key = `${key}:local:${String(discriminator)}`;
  }

  return buildHashKey(key);
}

function buildHashKey(key: string): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && crypto.subtle.digest) {
      const msgUint8 = new TextEncoder().encode(key);
      return crypto.subtle.digest('SHA-256', msgUint8).then(hashBuffer => {
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
        return hashHex.slice(0, 32);
      });
    }
  } catch (err) {
    console.warn('SubtleCrypto error, falling back to DJB2:', err);
  }

  // Fallback síncrono
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    const char = key.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash |= 0; // Convert to 32-bit integer
  }
  return Promise.resolve('fb_' + Math.abs(hash).toString(36));
}

