import { ArrowLeft, BookOpen, UserCheck, ShieldAlert, Key, Globe, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { APP_CONFIG } from '../config/appConfig';
import { useAuth } from '../contexts/AuthContext';

export default function TermosUso() {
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
            <BookOpen className="w-5 h-5" />
          </div>
          <h1 className="text-xl md:text-2xl font-bold text-[var(--dd-ink)]">
            Termos de Uso
          </h1>
        </div>
      </div>

      <div className="space-y-7 text-sm text-[var(--dd-ink-secondary)] leading-relaxed max-w-[65ch]">
        <div className="p-4 rounded-xl bg-[var(--dd-primary-soft)] border border-[var(--dd-primary-border)] flex items-start gap-3">
          <Info className="w-5 h-5 text-[var(--dd-primary)] shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold text-xs text-[var(--dd-primary)]">Termos de Utilização do Sistema</p>
            <p className="mt-1 text-xs text-[var(--dd-ink-secondary)]">
              Estes termos estabelecem as regras de acesso e uso do Diário Digital. Atualizado em 25/05/2026.
            </p>
          </div>
        </div>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[var(--dd-primary)]" />
            1. Aceite dos Termos
          </h2>
          <p>Ao acessar e utilizar o sistema Diário Digital, você declara ter lido, compreendido e concordado em cumprir estes Termos de Uso em sua totalidade. Caso não concorde com qualquer uma das condições estabelecidas, você não deve utilizar a plataforma.</p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <Key className="w-4 h-4 text-[var(--dd-primary)]" />
            2. Conta, Senha e Acesso
          </h2>
          <p>O acesso ao sistema é restrito a servidores escolares autorizados (administradores, gestores, secretários, professores) e alunos regularmente matriculados. Você é responsável por:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Garantir o sigilo absoluto de suas credenciais de acesso (e-mail, matrícula e senha).</li>
            <li>Não compartilhar sua conta com terceiros sob qualquer pretexto.</li>
            <li>Notificar imediatamente a administração escolar caso detecte uso não autorizado ou suspeito de suas credenciais.</li>
          </ul>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[var(--dd-primary)]" />
            3. Regras de Uso e Proibições
          </h2>
          <p>Os usuários concordam em utilizar o Diário Digital estritamente para finalidades educacionais e pedagógicas legítimas. É terminantemente proibido:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Inserir informações falsas, incompletas ou não autorizadas relativas a alunos, notas ou frequências.</li>
            <li>Tentar contornar, violar ou comprometer as medidas de segurança ou autenticação do sistema.</li>
            <li>Utilizar a plataforma para divulgar, transmitir ou armazenar material abusivo, difamatório, ofensivo ou ilegal.</li>
            <li>Acessar ou tentar acessar dados de outros usuários que não correspondam à sua permissão ou atribuição de cargo.</li>
          </ul>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--dd-primary)]" />
            4. Responsabilidade da Plataforma e Limitações
          </h2>
          <p>O Diário Digital empenha-se em manter a estabilidade do sistema e a proteção de dados pessoais, no entanto:</p>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>O sistema é fornecido "como está", não garantindo a total isenção de indisponibilidades temporárias decorrentes de manutenção técnica ou falhas de rede externa.</li>
            <li>Fornecemos funcionalidades de cache offline (via Dexie.js), contudo, o usuário é responsável por garantir a posterior conexão à internet para que os dados sejam sincronizados com o servidor de forma oportuna.</li>
            <li>Não nos responsabilizamos por perdas de dados resultantes de falhas de hardware do usuário, conexões de internet inseguras ou vazamento de senhas decorrentes de negligência do próprio utilizador.</li>
          </ul>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[var(--dd-primary)]" />
            5. Suspensão de Acesso e Rescisão
          </h2>
          <p>O descumprimento de qualquer uma das regras de conduta descritas nestes Termos de Uso poderá resultar na suspensão temporária ou cancelamento definitivo da conta do usuário pela administração escolar, sem prejuízo de eventuais responsabilizações administrativas, civis ou criminais.</p>
        </section>

        <section className="space-y-2.5">
          <h2 className="text-base font-bold text-[var(--dd-ink)] flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[var(--dd-primary)]" />
            6. Alterações Futuras
          </h2>
          <p>Estes Termos de Uso podem ser alterados periodicamente pela equipe de desenvolvimento para refletir modificações técnicas ou novos requisitos legais. Sempre que houver uma alteração significativa, a nova versão será informada através de avisos no sistema ou exigência de novo aceite de termos no login.</p>
        </section>
      </div>

      <footer className="pt-5 border-t border-[var(--dd-border)] text-xs text-[var(--dd-ink-muted)]">
        © {APP_CONFIG.YEAR} DC Digital. Termos legais de uso do sistema.
      </footer>
    </div>
  );
}
