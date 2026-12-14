function Papel() {
  const uid = React.useId();
  return (
    <svg style={{position:'absolute',inset:0,pointerEvents:'none',width:'100%',height:'100%',opacity:.1,mixBlendMode:'multiply',zIndex:2}} aria-hidden='true' xmlns='http://www.w3.org/2000/svg'>
      <defs>
      <filter id={uid+'pulpa'}>
      <feTurbulence baseFrequency='.72' numOctaves='3' seed='9' stitchTiles='stitch' type='fractalNoise'/>
      <feColorMatrix type='saturate' values='0'/>
      </filter>
      <pattern id={uid+'papel'} width='164' height='164' patternUnits='userSpaceOnUse'>
      <rect width='164' height='164' filter={'url(#'+uid+'pulpa)'}/>
      </pattern>
      </defs>
      <rect width='100%' height='100%' fill={'url(#'+uid+'papel)'}/>
      </svg>
  );
}

function Rotulo() {
  return (
    <svg style={{display:'block',width:'100%'}} role='img' aria-label='Luthadel' viewBox='0 0 580 135' fill='currentColor'>
      <g>
      <path d='M1 22Q22 -2 48 10Q75 22 91 5Q83 26 56 26V99Q71 96 87 101Q97 105 99 97Q98 122 83 124Q36 112 6 127L19 108L30 105V24Q14 18 1 32ZM18 96Q7 91 11 70L15 40L23 34L22 78Q21 93 18 96M45 29V102L49 101V29Z' fillRule='evenodd'/>
      <path d='M96 53L121 40L125 43V95L131 101L146 90V57L141 52L165 40L169 43V95L177 101L158 115L147 105V101L123 115L103 101V59ZM181 44L209 9V42H228L221 55H209V95L218 100L227 94L230 99L209 115L187 103V55H177ZM227 15L254 3L257 7V53L279 40L297 51V105Q297 126 271 135Q278 123 275 104V59L269 55L257 63V99L264 105L242 115L227 105L235 98V22Z'/>
      <path fillRule='evenodd' d='M307 54L336 40L368 49V96L376 101L357 115L346 105V102L322 115L304 103V81L346 67V58L321 51L312 56L325 62L314 71L304 64ZM346 76L327 83V97L334 101L346 94ZM385 11L410 2L447 32V99L409 115L381 101V58L411 42L425 49V43ZM425 59L410 53L403 58V95L421 103L425 101ZM457 57L492 40L521 71L480 89V96L501 102L516 92L520 97L491 115L457 103ZM480 80L499 71L481 51L480 52Z'/>
      <path d='M523 16L552 3L556 6V94L565 101L576 94L579 99L556 115L533 103V24Z'/>
      </g>
      </svg>
  );
}

function Alba() {
  return (
    <svg width="36" viewBox='0 0 48 29' fill='currentColor' aria-hidden='true'>
      <path d='M13 21a11 11 0 0 1 22 0ZM2 22H46L39 24H8ZM13 26H36L28 28H20ZM23 8L24 0L25 8ZM17 10L15 3L19 9ZM12 14L6 8L14 12ZM10 19L0 16L11 17ZM29 9L34 2L31 10ZM34 12L42 8L36 14ZM37 17L48 16L38 19Z'/>
      </svg>
  );
}

function Flecha() {
  return (
    <svg width="28" viewBox='0 0 28 16' aria-hidden='true'>
      <path d='M0 8L24 7M17 1L26 7L17 14' fill='none' stroke='currentColor' strokeWidth='1.8'/>
      </svg>
  );
}

function Remate() {
  return (
    <svg aria-hidden='true' style={{display:'block',width:110,margin:'32px auto',color:bermellon}} viewBox='0 0 144 36' fill='currentColor'>
      <path d='M0 18L50 16L60 18L50 20ZM144 18L94 16L84 18L94 20Z'/>
      <path d='M72 4L74 16L83 18L74 19L72 33L70 20L61 18L70 16Z'/>
      </svg>
  );
}

function Estampa({ tipo }) {
  const uid = React.useId();
  if (tipo === 'tejados') return (
    <svg style={{display:'block',width:'100%',maxHeight:490}} viewBox="0 0 720 510" aria-hidden="true" fill="#201c20">
      <defs>
      <filter id={uid+'bite'} x='-5%' y='-5%' width='110%' height='110%'>
      <feTurbulence type='fractalNoise' baseFrequency='.48' numOctaves='3' seed='9' result='w'/>
      <feDisplacementMap in='SourceGraphic' in2='w' scale='2.9' xChannelSelector='R' yChannelSelector='G'/>
      </filter>
      <filter id={uid+'dust'}>
      <feTurbulence baseFrequency='.58' numOctaves='3' type='fractalNoise'/>
      <feColorMatrix values='0 0 0 0 1 0 0 0 0 .94 0 0 0 0 .84 6 0 0 0 -3.76'/>
      <feComposite in2='SourceGraphic' operator='in'/>
      </filter>
<pattern id={uid+'hair'} width='3' height='5' patternUnits='userSpaceOnUse' patternTransform='rotate(23)'>
      <path fill='#f8f2e3' d='M0 0H1V5H0Z'/>
      </pattern>
      <pattern id={uid+'pane'} width='12' height='21' patternUnits='userSpaceOnUse'>
      <path fill='#f8f2e3' d='M2 14V6L4 3L6 6V14Z'/>
      </pattern>
      <g id={uid+'spark'}>
      <path d='M0 -13L2 -2L10 0L2 1L0 14L-2 2L-10 0L-2 -2Z'/>
      </g>
      <g id={uid+'cut'}>
      <path d='M0 0V-97L-5 -104L0 -107L5 -132L9 -110L20 -150L27 -215L34 -149L44 -108L49 -139L51 -106L58 -103L54 -96V0Z'/>
      <path d='M1 -105H45L5 -102ZM3 -98H26L9 -96ZM5 -64H28L-1 -62ZM23 -114L27 -191L18 -126ZM6 -69V-91L9 -94L12 -90V-69ZM16 -69V-91L19 -94L22 -90V-69ZM30 -70V-89L33 -93V-70ZM39 -70V-91L42 -94V-69ZM6 -24V-55L9 -58L11 -54V-24ZM16 -24V-53L19 -58L21 -55V-24Z' fill='#f8f2e3'/>
      <path d='M1 -100H27V-5H1Z' fill={'url(#'+uid+'hair)'}/>
      </g>
      <g id={uid+'villa'}>
      <path d='M0 0V-61L-3 -63L12 -89H46V-100H53V-87H72L95 -63L91 -60V0Z'/>
      <path d='M0 -62H45L69 -85H15ZM49 -60L72 -84L90 -61V0H49ZM2 -57H44V0H2Z' fill={'url(#'+uid+'hair)'}/>
      <path fill={'url(#'+uid+'pane)'} d='M4 -57H43V0H4ZM62 -58H80V0H62Z'/>
      <path d='M-1 -63H46L71 -88L46 -60ZM59 -49L72 -69L84 -49L72 -62Z' fill='#f8f2e3'/>
      </g>
      </defs>
      <g filter={'url(#'+uid+'bite)'}>
      <circle cx='363' cy='235' r='220' fill='#df432c'/>
      <circle cx='333' cy='225' r='199'/>
      <circle cx='333' cy='225' r='199' filter={'url(#'+uid+'dust)'}/>
      <g fill='#f8f2e3'>
      <use href={'#'+uid+'spark'} transform='translate(344 122) scale(2.9)'/>
      <use href={'#'+uid+'spark'} transform='translate(239 201) scale(.96)'/>
      <use href={'#'+uid+'spark'} transform='translate(453 158) scale(1.38)'/>
      <use href={'#'+uid+'spark'} transform='translate(264 77) scale(.86)'/>
      <use href={'#'+uid+'spark'} transform='translate(298 172) scale(.64)'/>
      <use href={'#'+uid+'spark'} transform='translate(380 242) scale(.76)'/>
      <use href={'#'+uid+'spark'} transform='translate(416 78) scale(.68)'/>
      <use href={'#'+uid+'spark'} transform='translate(192 143) scale(.58)'/>
      <path d='M318 123L229 148L320 121ZM366 114L487 77L365 116ZM339 116L325 102L338 119ZM348 124L370 141L349 128ZM206 210L127 223L198 219L72 237L278 222L154 250L302 231L226 251L47 275L63 202L147 209L226 193L148 214ZM453 184L575 169L496 186L681 149L684 190L450 225L544 203L401 217L516 191L431 200L531 174ZM112 175L248 153L132 179ZM322 270L566 220L565 270L475 286L514 269L337 289L454 261ZM95 280L337 229L211 268L354 243L281 269L331 266L262 279L376 260L298 288L365 281L282 306L344 302L229 331L154 339L139 304Z'/>
      <path stroke='#f8f2e3' strokeLinecap='round' strokeWidth='3' d='M230 116h.1M249 99h.1M298 89h.1M279 141h.1M315 55h.1M388 105h.1M410 151h.1M374 187h.1M259 169h.1M326 214h.1M351 184h.1M413 169h.1M486 133h.1M423 123h.1M453 117h.1M392 56h.1M310 237h.1'/>
      </g>
<path fill='#df432c' d='M42 299L211 265L156 287L88 297L124 287ZM412 203L675 150L576 179L637 173L520 199L566 187ZM84 190L170 172L51 206Z'/>
      <g opacity='.55'>
      <use href={'#'+uid+'cut'} transform='translate(135 374) scale(.56 .65)'/>
      <use href={'#'+uid+'cut'} transform='translate(109 380) scale(.42 .48)'/>
      <use href={'#'+uid+'villa'} transform='translate(85 383) scale(.7)'/>
      <use href={'#'+uid+'villa'} transform='translate(161 383) scale(.5)'/>
      <use href={'#'+uid+'cut'} transform='translate(307 399) scale(.56)'/>
      <use href={'#'+uid+'villa'} transform='translate(293 406) scale(.7)'/>
      <use href={'#'+uid+'cut'} transform='translate(353 392) scale(.5 .73)'/>
      <use href={'#'+uid+'cut'} transform='translate(384 392) scale(.68 .83)'/>
      <use href={'#'+uid+'cut'} transform='translate(627 383) scale(.8 .61)'/>
      </g>
<path d='M118 402L140 345L242 330L344 372L424 336L460 303L576 284L668 346L651 425L489 462L150 428Z'/>
      <use href={'#'+uid+'cut'} transform='translate(438 388) scale(.8 1.03)'/>
      <use href={'#'+uid+'cut'} transform='translate(500 389) scale(1.45 1.73)'/>
      <use href={'#'+uid+'cut'} transform='translate(591 401) scale(.78 1.08)'/>
      <path d='M485 339L532 283L616 294L567 328V403H485Z'/>
      <use href={'#'+uid+'villa'} transform='translate(334 436) scale(.96)'/>
      <use href={'#'+uid+'villa'} transform='translate(398 451) scale(1.16)'/>
      <use href={'#'+uid+'villa'} transform='translate(477 426) scale(1.2 1.46)'/>
      <use href={'#'+uid+'villa'} transform='translate(555 438) scale(1.28 .92)'/>
      <use href={'#'+uid+'villa'} transform='translate(76 421) scale(.95 .85)'/>
      <path d='M38 451L259 424L401 450L556 394L601 404L707 389L639 418L680 415L593 458L648 456L491 476L590 482L350 486L415 496L88 484L180 476L8 469L117 457Z'/>
      <path d='M64 405L177 346L294 344L331 411L323 417L323 463L84 455V413Z'/>
      <path fill={'url(#'+uid+'hair)'} d='M64 405L177 346L211 410L78 410ZM81 417H201V453H81Z'/>
      <path fill='#f8f2e3' d='M67 401L177 343L290 342L178 348L213 410L175 353ZM77 413L212 414L308 408L212 417ZM121 392L167 367L166 369ZM150 397L170 380L171 398Z'/>
<path d='M206 347L212 340L227 308L219 315L197 322Q215 301 215 290Q221 276 230 275L230 271Q222 266 225 257Q230 246 243 252L247 255L245 257L251 263L247 265L247 270L242 272L243 276Q251 279 252 292L258 311L254 312L246 297L251 320L245 318L249 339L259 345H241L234 314L222 345Z'/>
      <path fill='#df432c' d='M245 276L228 272C209 277 199 277 183 269C147 251 135 299 83 277L105 291L91 296C147 301 156 267 183 281Q211 295 243 283ZM220 281Q185 287 168 301Q186 293 206 295Z'/>
      <path fill='#f8f2e3' d='M236 287L245 311L240 308L233 295ZM232 255L237 254L229 260ZM33 463L201 465L80 470L145 466ZM297 472L526 469L360 479L418 475ZM425 454L586 418L542 438L559 427ZM110 438L207 431L166 439ZM469 464L626 446L572 456L613 449Z'/>
      <path stroke='#201c20' strokeWidth='1.8' fill='none' d='M294 359Q417 424 595 295M288 367Q404 435 611 290M562 269Q611 321 697 254M559 274Q644 344 700 264'/>
      <path d='M37 360L147 323L33 351L85 339ZM76 437L188 425L43 425L120 419L145 443ZM459 496L597 488L473 490ZM580 467L724 437L619 463Z'/>
      </g>
      <path filter={'url(#'+uid+'dust)'} d='M120 328L139 309L284 353L392 354L425 260L524 197L584 312L655 348L640 427L528 473L170 477L94 436Z'/>
    </svg>
  );
  return (
    <svg style={{display:'block',width:'100%',maxHeight:490}} viewBox="0 0 100 96" aria-hidden="true" fill="currentColor">
      <defs>
      <filter id={uid+'bite'} x='-5%' y='-5%' width='110%' height='110%'>
      <feTurbulence type='fractalNoise' baseFrequency='.48' numOctaves='3' seed='9' result='w'/>
      <feDisplacementMap in='SourceGraphic' in2='w' scale='2.9' xChannelSelector='R' yChannelSelector='G'/>
      </filter>
      <filter id={uid+'dust'}>
      <feTurbulence baseFrequency='.58' numOctaves='3' type='fractalNoise'/>
      <feColorMatrix values='0 0 0 0 1 0 0 0 0 .94 0 0 0 0 .84 6 0 0 0 -3.76'/>
      <feComposite in2='SourceGraphic' operator='in'/>
      </filter>
<pattern id={uid+'hair'} width='3' height='5' patternUnits='userSpaceOnUse' patternTransform='rotate(23)'>
      <path fill='#f8f2e3' d='M0 0H1V5H0Z'/>
      </pattern>
      </defs>
      {tipo === 'lluvia' ? (
      <g filter={'url(#'+uid+'bite)'}>
      <path d='M9 34Q4 19 23 19Q28 1 43 9Q62 -4 73 15Q91 12 88 26Q103 31 92 37L43 39L79 33L26 36L40 32Z'/>
      <path d='M20 31Q15 23 27 23Q29 9 44 14Q57 3 68 14L55 12L43 18L40 16L32 18L27 27Z' fill='#f8f2e3'/>
      <path d='M24 28L38 14H59L42 30ZM61 29L69 19H81L78 28Z' fill={'url(#'+uid+'hair)'}/>
      <path d='M18 45L9 67L14 64ZM32 40L20 65L26 58ZM48 45L37 67L43 63ZM67 41L55 66L61 62ZM84 43L71 67L77 63ZM90 56L82 81L88 74Z' fill='#df432c'/>
      <path d='M11 92L8 83L26 68L51 83L60 79L38 67L58 65L84 84L90 91ZM22 73L25 50L28 55L28 71ZM66 74L67 54H72V77Z'/>
      <path fill='#f8f2e3' d='M17 85L27 73L44 86L27 78ZM26 89V82H31V89ZM57 84L77 87L63 87Z'/>
      </g>
      ) : tipo === 'gramofono' ? (
      <g filter={'url(#'+uid+'bite)'}>
      <path d='M17 71L51 66L83 72V76L78 77V88L42 94L20 90V77L16 76ZM24 69L25 37L30 40L31 66ZM30 44Q51 49 67 19L70 43Q47 42 36 57L26 53Z'/>
      <path fill='#df432c' d='M58 34Q52 17 61 5Q72 -2 80 13Q96 17 90 38Q96 51 84 54Q72 64 67 48Q58 47 58 34Z'/>
      <path d='M64 15Q68 3 76 17Q87 19 84 36Q88 46 80 48Q75 54 68 41Q59 35 64 15ZM31 65Q52 57 73 65L58 69Z'/>
      <path d='M62 15L69 27L75 41L61 34Z' fill='#df432c'/>
      <path d='M20 73L41 77L79 73L43 81ZM26 81L43 84L43 90L41 85ZM33 47L54 40L36 51ZM51 86L73 82L58 87Z' fill='#f8f2e3'/>
      <path d='M34 46L60 18L65 40L38 52Z' fill={'url(#'+uid+'hair)'}/>
      </g>
      ) : (
        <Vineta tipo={tipo} uid={uid} />
      )}
    </svg>
  );
}

function Vineta({ tipo, uid }) {
  const rayado = `url(#${uid}hair)`;
  const papel = '#f8f2e3';
  const rojo = '#df432c';
  const grano = `url(#${uid}bite)`;
  switch (tipo) {
    case 'tren':
      return (
        <g filter={grano}>
          <path fill={rojo} d="M4 31Q56 28 54 12Q66 27 81 10Q78 33 4 31M16 38L62 32L39 37Z" />
          <path d="M3 47L35 40V36L61 33V43L83 38V28H78L75 18L94 16L91 27L88 29V39L94 44V63L99 70L81 73L79 62L4 69Z" />
          <path fill={papel} d="M6 50L14 49V56L6 57ZM19 48L28 47V54L19 55ZM42 41L54 40V49L42 51ZM63 46L83 44L66 48ZM84 42L88 60L82 57Z" />
          <circle cx="52" cy="65" r="11"/><circle cx="72" cy="64" r="8"/><circle cx="24" cy="67" r="7"/>
          <path fill={papel} d="M20 68L54 63L75 65L52 67Z"/><path d="M3 79L97 73L36 80L64 81L15 86L31 81Z"/>
        </g>
      );
    case 'luna':
      return (
        <g filter={grano}>
          <circle cx="52" cy="43" r="35" />
          <path fill={papel} d="M55 10A33 33 0 0 0 54 76Q21 39 55 10Z" />
          <path fill={rayado} d="M59 10Q32 37 58 76Q52 39 78 22Z" />
          <path fill={rojo} d="M69 25L71 35L79 36L71 38L69 48L67 38L59 36L67 34ZM5 73L56 52L31 65L92 48L44 67L71 64L13 81L31 71Z" />
          <path d="M36 83L94 65L68 78L88 74L51 86Z" />
        </g>
      );
    case 'isla':
      return (
        <g filter={grano}>
          <circle cx="64" cy="36" r="25" fill={rojo}/>
          <path fill={papel} d="M30 33L77 31L53 34L97 37L24 36ZM52 18L62 17L57 20Z"/>
          <path d="M3 62L18 52L26 35L30 39L39 17L47 36L56 48L62 43L68 51L92 59L51 63L65 67L8 68L31 64Z"/>
          <path fill={rayado} d="M39 22L37 53L13 61L31 43ZM49 42L74 57L55 52Z"/>
          <path d="M0 72L50 71L23 75L93 70L52 78L68 80L12 80L34 77ZM31 85L59 83L43 87Z" />
          <path d="M7 25Q15 21 18 27Q21 22 28 23L18 30ZM67 9L75 10L82 5L76 13Z"/>
        </g>
      );
    case 'libro':
      return (
        <g filter={grano}>
          <path d="M6 29L45 35L87 17L95 65L53 82L10 73Z"/>
          <path fill={papel} d="M10 22Q30 19 47 33L51 75Q35 65 15 67ZM49 33Q66 17 84 15L88 62L53 74Z"/>
          <path d="M12 19Q28 13 48 32Q28 21 10 23ZM47 32Q62 14 84 12L84 17Q65 19 47 36ZM21 34L41 40L23 37ZM22 40L43 46L23 43ZM21 47L38 53L22 50ZM57 41L81 30L80 34ZM57 48L81 39L80 42ZM57 55L72 48L71 51Z"/>
          <path fill={rojo} d="M63 21L72 18L77 66L71 61L68 68Z"/>
        </g>
      );
    case 'disco':
      return (
        <g filter={grano}>
          <circle cx="49" cy="49" r="38"/>
          <circle cx="49" cy="49" r="34" stroke={papel} fill="none"/>
          <path fill={rayado} d="M15 43Q22 21 38 18L47 45ZM56 54L81 60Q76 73 58 81Z"/>
          <circle cx="49" cy="49" r="14" fill={rojo}/><circle cx="49" cy="49" r="2.5" fill={papel}/>
          <path fill={papel} d="M37 69L74 26L84 19L43 68Z"/>
          <path fill={rojo} d="M37 68L77 18L97 4L88 24L83 22L42 71ZM7 9L9 16L15 18L9 19L7 26L6 20L0 18L6 16Z"/>
        </g>
      );
    default:
      return (
        <g filter={grano}>
          <circle cx="53" cy="44" r="29" fill={rojo}/>
          <path d="M5 74L27 57L34 61L41 26L46 50L53 9L58 52L69 60L76 34L81 64L95 74L37 78L68 81L12 83L47 74Z"/>
          <path fill={rayado} d="M8 74L26 60L42 74ZM47 53L53 18L54 52Z"/>
        </g>
      );
  }
}
