export const quickGuides: { title: string; steps: string[] }[] = [
  {
    title: "Calendário",
    steps: [
      "Clique em “Nova atividade”, informe título, tipo e data e depois clique em “Criar atividade”.",
      "Clique em um dia para ver as atividades dele, marcar como concluída, copiar, editar ou excluir.",
      "Filtre por loja e responsável e mostre ou oculte tipos na lateral “Atividades” (no layout compacto, em “Filtrar” e “Categorias”).",
      "Para cadastrar várias de uma vez, abra o menu do seu nome e escolha “Importar lista”.",
    ],
  },
  {
    title: "Controle de Materiais",
    steps: [
      "No Calendário, clique em “Controle de Materiais” para acompanhar os materiais.",
      "Para reservar, abra o dia desejado e clique em “Reservar material” na atividade.",
      "Se mudar as datas de uma atividade, salve antes de reservar o material.",
      "Confira em “Pendências” o que ainda precisa de atenção.",
    ],
  },
  {
    title: "Atividades Multidias e Atrasadas",
    steps: [
      "No formulário, preencha a primeira data e o campo “Até” para criar uma atividade de vários dias.",
      "Ao concluir uma atividade sem repetição, todos os dias do intervalo são concluídos juntos.",
      "“Atrasadas” reúne as atividades sem repetição, do último ano, com prazo vencido e não concluídas.",
      "Na lista, marque o círculo de conclusão ou abra a atividade para editar o prazo.",
    ],
  },
  {
    title: "Atalhos e Busca Global",
    steps: [
      "Pressione a tecla / (fora de campos de texto) ou clique na lupa no topo para buscar no sistema, usando as setas para navegar.",
      "Escolha um resultado para abri-lo.",
      "Pressione Esc para fechar os menus, os filtros e as janelas.",
      "Nos menus do topo, use as setas para cima e para baixo para navegar.",
    ],
  },
];

export const faqs: { question: string; answer: string }[] = [
  { question: "Onde fica o “Importar lista”?", answer: "No menu do seu nome, no canto superior direito. Ele abre a importação no Calendário." },
  { question: "Por que uma atividade repetida não aparece em Atrasadas?", answer: "A lista considera apenas atividades sem repetição, para que cada ocorrência antiga de uma rotina não se acumule." },
  { question: "Como deixar as abas de materiais em um único menu?", answer: "Em Configurações, na aba Preferências, escolha o layout compacto das abas e salve." },
  { question: "Ocultar um tipo de atividade apaga as atividades?", answer: "Não. Apenas esconde do seu calendário. Você pode mostrar novamente na lateral “Atividades” (no layout compacto, em “Categorias”)." },
  { question: "Como vejo quem alterou alguma coisa?", answer: "Abra o menu do seu nome e escolha “Histórico”. É possível filtrar por usuário." },
  { question: "Como imprimo o calendário?", answer: "No Calendário, escolha o mês e clique no ícone de impressora." },
];
