import { formatMatriculaCpf } from '../../utils/formatters';
import { retratoPorSexo } from '../../utils/retratoAluno';

export interface CadastroAluno {
  nome: string;
  matricula: string;
  data_nascimento: string;
  sexo: string;
  nome_responsavel: string;
  telefone?: string;
  endereco: string;
  escola_nome: string;
  turma_nome: string;
  turma_turno: string;
  turma_ano: string;
  ensino_modalidade: string;
  numero_aluno: number;
}

function formatDataBr(iso?: string) {
  if (!iso || iso === '---') return '—';
  try {
    return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString('pt-BR');
  } catch {
    return iso;
  }
}

function labelSexo(sexo?: string) {
  const s = (sexo || '').trim().toUpperCase();
  if (s === 'M' || s === 'MASCULINO') return 'Masculino';
  if (s === 'F' || s === 'FEMININO') return 'Feminino';
  if (!sexo || sexo === '---') return '—';
  return sexo;
}

export default function CadastroTab({ aluno }: { aluno: CadastroAluno }) {
  const retrato = retratoPorSexo(aluno.sexo);
  const matricula = formatMatriculaCpf(aluno.matricula) || aluno.matricula || '—';

  return (
    <div className="aluno-cadastro">
      <header className="aluno-cadastro-hero">
        {retrato ? (
          <img className="aluno-cadastro-avatar" src={retrato} alt="" />
        ) : (
          <span className="aluno-cadastro-avatar" aria-hidden="true">{aluno.nome.slice(0, 1)}</span>
        )}
        <div className="aluno-cadastro-hero-copy">
          <h2>{aluno.nome}</h2>
          <p>Meu cadastro · somente leitura</p>
        </div>
      </header>

      <section className="aluno-cadastro-block" aria-labelledby="cadastro-pessoais">
        <h3 id="cadastro-pessoais">Dados pessoais</h3>
        <dl>
          <div>
            <dt>Data de nascimento</dt>
            <dd>{formatDataBr(aluno.data_nascimento)}</dd>
          </div>
          <div>
            <dt>Matrícula</dt>
            <dd>{matricula}</dd>
          </div>
          <div>
            <dt>Nº de chamada</dt>
            <dd>{aluno.numero_aluno || '—'}</dd>
          </div>
          <div>
            <dt>Sexo</dt>
            <dd>{labelSexo(aluno.sexo)}</dd>
          </div>
        </dl>
      </section>

      <section className="aluno-cadastro-block" aria-labelledby="cadastro-responsavel">
        <h3 id="cadastro-responsavel">Responsável</h3>
        <dl>
          <div>
            <dt>Nome do responsável</dt>
            <dd>{aluno.nome_responsavel || '—'}</dd>
          </div>
        </dl>
      </section>

      <section className="aluno-cadastro-block" aria-labelledby="cadastro-contato">
        <h3 id="cadastro-contato">Endereço e contato</h3>
        <dl>
          <div>
            <dt>Endereço</dt>
            <dd>{aluno.endereco || '—'}</dd>
          </div>
          <div>
            <dt>Telefone</dt>
            <dd>{aluno.telefone || '—'}</dd>
          </div>
        </dl>
      </section>

      <section className="aluno-cadastro-block" aria-labelledby="cadastro-escola">
        <h3 id="cadastro-escola">Escola e turma</h3>
        <dl>
          <div>
            <dt>Escola</dt>
            <dd>{aluno.escola_nome || '—'}</dd>
          </div>
          <div>
            <dt>Turma</dt>
            <dd>
              {aluno.turma_nome || '—'}
              {aluno.turma_turno ? ` · ${aluno.turma_turno}` : ''}
            </dd>
          </div>
          <div>
            <dt>Ano letivo</dt>
            <dd>{aluno.turma_ano || '—'}</dd>
          </div>
          <div>
            <dt>Modalidade</dt>
            <dd>{aluno.ensino_modalidade || '—'}</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
