import {useEffect,useState} from 'react';
import {Building2,CalendarDays} from 'lucide-react';
import {supabase} from '../../lib/supabase';
import {findSuggestedLogo,getEscolaLogo,LOGO_PADRAO_SEMED} from '../../utils/escolaUtils';

interface SchoolInfo {id:string;nome:string;logo_url?:string|null;inep?:string|null;distrito?:string|null}
interface SchoolIdentityProps {
  schoolId?: string;
  name: string;
  year: number;
  turn?: string;
  variant?: 'banner' | 'header';
  anosDisponiveis?: Array<{ ano: string; status: string }>;
  onChangeYear?: (ano: string) => void;
  isClosedYear?: boolean;
}
function SchoolMark({name,source}:{name:string;source:string}) {
  const [failedSources,setFailedSources]=useState<string[]>([]);
  const candidates=[...new Set([source,findSuggestedLogo(name),LOGO_PADRAO_SEMED].filter((candidate): candidate is string => Boolean(candidate)))];
  const currentSource=candidates.find(candidate=>!failedSources.includes(candidate))||null;
  const initials=name.trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0]).join('').toUpperCase()||'ES';
  return <div className="portal-school-mark">{currentSource?<img src={currentSource} alt={`Logo da ${name}`} onError={()=>setFailedSources(previous=>[...previous,currentSource])} referrerPolicy="no-referrer"/>:<span title="Identificação da escola — logo indisponível" aria-hidden="true">{initials}</span>}</div>;
}
const SCHOOL_CACHE_TTL_MS = 5 * 60_000;
const schoolInfoCache = new Map<string, { ts: number; data: SchoolInfo }>();
const schoolInfoInflight = new Map<string, Promise<SchoolInfo | null>>();

function fetchSchoolInfoCached(schoolId: string): Promise<SchoolInfo | null> {
  const cached = schoolInfoCache.get(schoolId);
  if (cached && Date.now() - cached.ts < SCHOOL_CACHE_TTL_MS) {
    return Promise.resolve(cached.data);
  }
  const existing = schoolInfoInflight.get(schoolId);
  if (existing) return existing;

  const p = (async () => {
    try {
      const { data, error } = await supabase
        .from('escolas')
        .select('id,nome,logo_url,inep,distrito')
        .eq('id', schoolId)
        .maybeSingle();
      if (!error && data) {
        const info = { ...data, id: schoolId } as SchoolInfo;
        schoolInfoCache.set(schoolId, { ts: Date.now(), data: info });
        return info;
      }
      return null;
    } catch {
      return null;
    }
  })().finally(() => {
    schoolInfoInflight.delete(schoolId);
  });

  schoolInfoInflight.set(schoolId, p);
  return p;
}

/** Reads the existing school registration; no record is created or changed. */
export default function SchoolIdentity({schoolId,name,year,turn,variant='banner',anosDisponiveis,onChangeYear,isClosedYear}:SchoolIdentityProps) {
  const [record,setRecord]=useState<SchoolInfo|null>(()=>(schoolId?schoolInfoCache.get(schoolId)?.data||null:null));
  useEffect(()=>{
    let active=true;
    if(!schoolId)return;
    const cached=schoolInfoCache.get(schoolId);
    if(cached&&Date.now()-cached.ts<SCHOOL_CACHE_TTL_MS){
      setRecord(cached.data);
      return;
    }
    void fetchSchoolInfoCached(schoolId).then(info=>{
      if(active&&info)setRecord(info);
    });
    return()=>{active=false};
  },[schoolId]);
  // Prevent a previous school's name or logo from appearing while another loads.
  const school=record?.id===schoolId?record:null;
  const schoolName=school?.nome?.trim()||name;
  const source=getEscolaLogo({logo_url:school?.logo_url,nome:schoolName});
  const temSeletorAno = Boolean(onChangeYear && anosDisponiveis && anosDisponiveis.length > 0);
  return <section className={`portal-school-identity ${variant==='header'?'is-header':''}`} aria-label="Identificação da escola"><SchoolMark key={`${schoolId}:${schoolName}:${source}`} name={schoolName} source={source}/><div className="portal-school-name"><span className="portal-eyebrow"><Building2 size={13}/> SUA ESCOLA</span><h2>{schoolName}</h2><div className="portal-school-meta">{school?.distrito&&<span>{school.distrito}</span>}{school?.inep&&<span>INEP {school.inep}</span>}{turn&&<span>{turn}</span>}</div></div><div className="portal-school-year"><CalendarDays size={19}/><span>Ano letivo{temSeletorAno ? (<select aria-label="Selecionar ano letivo" value={String(year)} onChange={(e) => onChangeYear?.(e.target.value)} className={`mt-0.5 block bg-transparent font-bold text-sm cursor-pointer focus:outline-none ${isClosedYear ? 'text-amber-700 dark:text-amber-400' : 'text-[var(--dd-ink)]'}`}>{anosDisponiveis!.map((a) => (<option key={a.ano} value={a.ano}>{a.ano}{a.status === 'ENCERRADO' ? ' (Encerrado)' : ''}</option>))}</select>) : (<strong>{year}</strong>)}</span></div></section>;
}
