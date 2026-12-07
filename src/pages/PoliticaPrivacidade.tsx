import { ArrowLeft, ShieldCheck, Mail, Calendar, Info, Users, Database } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PRIVACY_POLICY_VERSION } from '../constants/lgpdConstants';
import { APP_CONFIG } from '../config/appConfig';
import { useAuth } from '../contexts/AuthContext';

export default function PoliticaPrivacidade() {
  const { user } = useAuth();
  const backUrl = user ? (user.role === 'ALUNO' ? '/portal-aluno' : '/turmas') : '/';

  return (
    <div className="space-y-8 text-[var(--dd-ink)]">
      <div className="flex items-center gap-3.5 pb-5 border-b border-[var(--dd-border)]">
        <Link
          to={backUrl}
          className="dd-icon-button shrink-0"
          title="Voltar"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-4 h-4" />
        </Link>
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[var(--dd-primary-soft)] text-[var(--dd-primary)] grid place-items-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <h1 className="text-xl md:text-2xl font-bold text-[var(--dd-ink)]">
            Política de Privacidade
          </h1>
        </div>
      </div>

      <div className="space-y-7 text-sm text-[var(--dd-ink-secondary)] leading-relaxed max-w-[65ch]">
        <div className="p-4 rounded-xl bg-[var(--dd-primary-soft)] border border-[var(--dd-primary-border)] text-[var(--dd-ink)] flex items-start gap-3">
          <Info className="w-5 h-5 text-[var(--dd-primary)] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-xs text-[var(--dd-primary)]">Recursos de apoio à conformidade com a LGPD</p>
            <p className="mt-1 text-xs text-[var(--dd-ink-secondary)]">
              Esta política de privacidade foi elaborada em estrita conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018) para o sistema Diário Digital. Versão: {PRIVACY_POLICY_VERSION} (Atualizada em 25/05/2026).
            </p>
          </div>
        </div>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <Database className="w-4 h-4 text-[var(--dd-primary)]" />
            1. Quais dados são coletados?
          </h2>
          <p>O Diário Digital coleta e processa apenas os dados estritamente necessários para viabilizar a gestão escolar e o acompanhamento pedagógico. Os dados incluem:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong className="text-[var(--dd-ink)]">Para Alunos:</strong> Nome completo, CPF, data de nascimento, sexo, matrícula, nome do responsável legal, número de contato, endereço residencial, frequências presenciais e avaliações/notas escolares.</li>
            <li><strong className="text-[var(--dd-ink)]">Para Professores/Servidores:</strong> Nome completo, e-mail institucional/pessoal, CPF, telefone, vínculo contratual, departamento e alocações de turmas/disciplinas.</li>
            <li><strong className="text-[var(--dd-ink)]">Para Gestores/Administradores:</strong> Nome completo, e-mail institucional e cargo administrativo.</li>
          </ul>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--dd-primary)]" />
            2. Finalidade e Base Legal do Tratamento
          </h2>
          <p>O tratamento de dados pessoais no Diário Digital fundamenta-se nas seguintes bases legais e finalidades:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong className="text-[var(--dd-ink)]">Execução de Contrato ou Procedimentos Preliminares:</strong> Prestação dos serviços educacionais contratados, controle de presença diária e lançamento de notas escolares.</li>
            <li><strong className="text-[var(--dd-ink)]">Cumprimento de Obrigação Legal ou Regulatória:</strong> Emissão de boletins escolares oficiais e manutenção de registros acadêmicos obrigatórios exigidos pela Lei de Diretrizes e Bases da Educação Nacional (LDB - Lei nº 9.394/1996).</li>
            <li><strong className="text-[var(--dd-ink)]">Consentimento:</strong> Coleta opcional de preferências ou comunicações acessórias (quando expressamente solicitado e aceito).</li>
          </ul>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <Users className="w-4 h-4 text-[var(--dd-primary)]" />
            3. Compartilhamento de Dados com Terceiros
          </h2>
          <p>Não comercializamos ou compartilhamos dados pessoais para fins de publicidade. O compartilhamento ocorre apenas quando indispensável para a prestação do serviço público ou cumprimento legal:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Com a respectiva Escola vinculada e Secretaria de Educação competente para fins pedagógicos oficiais.</li>
            <li>Com autoridades governamentais por força de lei (por exemplo, auditoria do Censo Escolar).</li>
            <li>Com o provedor de infraestrutura e hospedagem (Supabase / Vercel), sob acordos rigorosos de segurança e confidencialidade.</li>
          </ul>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--dd-primary)]" />
            4. Uso de Cookies e Cache Offline
          </h2>
          <p>O Diário Digital utiliza estritamente <strong className="text-[var(--dd-ink)]">cookies essenciais</strong> e uma cópia local neste aparelho, que servem para:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Manter a sessão do usuário ativa e segura.</li>
            <li>Guardar temporariamente as aulas neste aparelho, para lançar frequência e notas sem internet e enviar tudo quando a conexão voltar.</li>
            <li>Salvar as preferências de privacidade definidas pelo próprio usuário no aviso inicial.</li>
          </ul>
          <p>Por serem de natureza essencial para o funcionamento do sistema de diários escolares e portal do aluno, estes cookies não podem ser desativados sem comprometer a usabilidade do aplicativo.</p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--dd-primary)]" />
            5. Direitos do Titular de Dados
          </h2>
          <p>Em conformidade com o Artigo 18 da LGPD, os usuários e seus responsáveis legais podem exercer os seguintes direitos a qualquer momento:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Confirmar a existência de tratamento e obter acesso facilitado aos seus dados.</li>
            <li>Solicitar a correção de dados incompletos, inexatos ou desatualizados.</li>
            <li>Solicitar a portabilidade ou obter uma cópia de seus dados em formato estruturado (JSON).</li>
            <li>Requerer a eliminação de dados pessoais que não sejam obrigatórios por lei.</li>
            <li>Revogar consentimentos anteriormente concedidos.</li>
          </ul>
          <p>
            Para exercer esses direitos, utilize nosso{' '}
            <Link to="/solicitacao-lgpd" className="text-[var(--dd-primary)] font-semibold hover:underline">
              Formulário de Solicitação LGPD
            </Link>{' '}
            disponível publicamente no rodapé.
          </p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[var(--dd-primary)]" />
            6. Retenção de Dados
          </h2>
          <p>Os dados acadêmicos e cadastrais são mantidos no sistema durante todo o período letivo ativo ou pelo prazo regulatório necessário para a emissão de históricos e documentos oficiais, conforme normas do Ministério da Educação e órgãos estaduais/municipais de ensino.</p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <Mail className="w-4 h-4 text-[var(--dd-primary)]" />
            7. Contato do Encarregado (DPO)
          </h2>
          <p>
            Se você tiver alguma dúvida sobre esta política de privacidade ou sobre as atividades de tratamento de dados do Diário Digital, entre em contato com nosso Encarregado pelo e-mail:{' '}
            <a href="mailto:dpo@dcdigital.org" className="text-[var(--dd-primary)] font-semibold hover:underline">
              dpo@dcdigital.org
            </a>.
          </p>
        </section>
      </div>

      <footer className="pt-5 border-t border-[var(--dd-border)] text-xs text-[var(--dd-ink-muted)]">
        © {APP_CONFIG.YEAR} DC Digital. Recursos de conformidade legal.
      </footer>
    </div>
  );
}
