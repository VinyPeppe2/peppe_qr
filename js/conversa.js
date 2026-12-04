/* Leitor QR - Peppe · js/conversa.js
 * CONVERSA da florzinha, estilo WhatsApp: balões, respostas rápidas e conversas que se ligam entre si.
 * Explica o que o app faz HOJE (vender, estorno, estoque e produtos, Pix/cartão/conferir, celular↔PC, conexão e acesso)
 * e leva ao «Falar com o caixa» (nome e WhatsApp configuráveis em Ajustes; vale neste aparelho).
 * Só usa fatos que já estão nos assuntos da florzinha. Motor: js/conversa-motor.js. Depende de: flor.js, cerebro.js, base.js.
 */
"use strict";
PeppeGuard.mod("conversa");

const CV_CAIXA = "peppe-caixa";
const cvCaixa = () => { const c = jget(CV_CAIXA, {}); return { nome: String(c.nome || "").trim().slice(0, 30) || "o caixa", fone: String(c.fone || "").replace(/\D/g, "").slice(0, 15) }; };

/* ---------- as conversas (dados) ---------- */
const CV_MENU = [["🛒 Vender", "v0"], ["↩️ Desfazer uma venda", "e0"], ["📦 Estoque e produtos", "s0"], ["💳 Pix, cartão e conferir", "p0"], ["🖥️ Celular ↔ PC", "pc0"], ["💰 Contas e fluxo de caixa", "k0"], ["🔌 Internet e acesso", "c0"], ["🙋 Falar com o caixa", "x0"]];
const CV = {
  inicio: "menu", extras: ["nao", "k_lanca"],
  passos: {
    menu: { tipo: "botoes", texto: "{saudacao}, {primeiro_nome}! 🌸 Sou a florzinha. Sobre o que você quer conversar?", opcoes: CV_MENU.map(([rotulo, vai]) => ({ rotulo, vai })) },
    nao: { tipo: "msg", texto: ["Hmm, não entendi essa. 🤔 Escolha um assunto, ou fale com {caixa_nome}."], vai: "menu" },
    mais: { tipo: "botoes", texto: "Quer ver mais alguma coisa?", opcoes: [{ rotulo: "Voltar ao menu", vai: "menu" }, { rotulo: "Falar com o caixa", vai: "x0" }, { rotulo: "Era só isso", vai: "fim" }] },
    fim: { tipo: "msg", texto: "Combinado! Se a dúvida voltar, é só me chamar. 🌸" },

    /* ---------- 1. VENDER ---------- */
    v0: { tipo: "msg", texto: ["Vender é rápido. Resumindo:", "1️⃣ Em **Você › Vender**, procure o produto pelo nome, pelo apelido ou bipe o código. Cada toque soma 1 no carrinho.", "2️⃣ Confira o carrinho e escolha como o cliente paga: **Pix (QR)**, **dinheiro** ou **cartão**.", "3️⃣ Toque em **Finalizar venda**."], vai: "v1" },
    v1: { tipo: "botoes", texto: "O que você quer saber?", opcoes: [{ rotulo: "E se for Pix?", vai: "v_pix" }, { rotulo: "Cartão e dinheiro", vai: "v_cd" }, { rotulo: "Errei na venda", vai: "e0" }, { rotulo: "Não acho o produto", vai: "v_sumiu" }, { rotulo: "📍 Mostre na tela", vai: "v_tour" }, { rotulo: "Voltar ao menu", vai: "menu" }] },
    v_pix: { tipo: "msg", texto: ["No **Pix**, aparece o QR para o cliente pagar. A venda só conta como **recebida** quando o Pix é confirmado; até lá ela fica como *Pix aguardando*.", "Antes, o perfil Pix (a chave e o nome de quem recebe) precisa estar preenchido na aba **Pix**."], vai: "v_pix2" },
    v_pix2: { tipo: "botoes", texto: "Quer ver como preencher?", opcoes: [{ rotulo: "Como preencher o Pix", vai: "p_pix" }, { rotulo: "Voltar às vendas", vai: "v1" }, { rotulo: "Menu", vai: "menu" }] },
    v_cd: { tipo: "msg", texto: ["No **cartão**, a venda fica registrada aqui e o valor você passa na **maquininha**. No fim do dia, a conferência compara as duas coisas.", "No **dinheiro**, a venda também fica registrada; no fim você conta a gaveta e digita o valor em **Conferir**."], vai: "v1" },
    v_sumiu: { tipo: "msg", texto: ["Se o produto não aparece, pode ser que ele esteja **pausado** (fica cinza, com ⏸) ou ainda não esteja cadastrado.", "**Pausado:** toque nele na venda e responda *Sim* para reativar. **Não cadastrado:** Você › Produtos."], vai: "v_sumiu2" },
    v_sumiu2: { tipo: "botoes", texto: "Quer que eu explique algum?", opcoes: [{ rotulo: "Pausar e reativar", vai: "s_pausar" }, { rotulo: "Cadastrar produto", vai: "s_cad" }, { rotulo: "Voltar às vendas", vai: "v1" }] },
    v_tour: { tipo: "acao", acao: "topico", destino: "vender", texto: "Vou te mostrar na tela, passo a passo. 👇" },

    /* ---------- 2. DESFAZER (ESTORNO) ---------- */
    e0: { tipo: "msg", texto: ["Errou uma venda? Dá para **desfazer** (estornar).", "Vá em **Você › Resumo**, ache a venda em *últimas vendas* e toque em **Desfazer**. O estoque volta.", "Se o app está ligado ao servidor da festa, o administrador vê o estorno no painel, com quem fez e a hora. É só um aviso: ninguém está sendo acusado."], vai: "e1" },
    e1: { tipo: "botoes", texto: "Quer saber mais?", opcoes: [{ rotulo: "E o dinheiro ou Pix já pago?", vai: "e_din" }, { rotulo: "📍 Mostre na tela", vai: "e_tour" }, { rotulo: "Voltar ao menu", vai: "menu" }] },
    e_din: { tipo: "msg", texto: ["O app **não devolve dinheiro nem desfaz Pix** no banco: ele corrige o registro e o estoque.", "A devolução para o cliente você combina com {caixa_nome}."], vai: "e_din2" },
    e_din2: { tipo: "botoes", texto: "Quer falar com {caixa_nome} agora?", opcoes: [{ rotulo: "Falar com o caixa", vai: "x0" }, { rotulo: "Voltar ao menu", vai: "menu" }] },
    e_tour: { tipo: "acao", acao: "topico", destino: "estorno", texto: "Vou te mostrar na tela. 👇" },

    /* ---------- 3. ESTOQUE E PRODUTOS ---------- */
    s0: { tipo: "botoes", texto: "Estoque e produtos: o que você precisa?", opcoes: [{ rotulo: "Chegou mercadoria", vai: "s_ent" }, { rotulo: "Contar o que tem", vai: "s_cont" }, { rotulo: "Um produto acabou", vai: "s_pausar" }, { rotulo: "Cadastrar produto novo", vai: "s_cad" }, { rotulo: "Entrada por nota fiscal", vai: "s_nfe" }, { rotulo: "Voltar ao menu", vai: "menu" }] },
    s_ent: { tipo: "msg", texto: ["Em **Você › Estoque**, digite o nome (ou bipe o código) e tecle Enter: entra 1 unidade. Para mais, informe a **quantidade** e toque em **Entrada**.", "Dica: na florzinha, dá para escrever «entrou 24 coca». Ela mostra e pede confirmação antes de gravar."], vai: "s_ent2" },
    s_ent2: { tipo: "botoes", texto: "E agora?", opcoes: [{ rotulo: "Contar o que tem", vai: "s_cont" }, { rotulo: "📍 Mostre na tela", vai: "s_tour" }, { rotulo: "Estoque e produtos", vai: "s0" }] },
    s_cont: { tipo: "msg", texto: ["**Contagem** é quando você diz quanto realmente tem agora. A diferença fica registrada.", "O saldo é: entradas e contagens, menos as vendas. Produto abaixo do mínimo aparece em destaque no Resumo."], vai: "s_cont2" },
    s_cont2: { tipo: "botoes", texto: "E agora?", opcoes: [{ rotulo: "Chegou mercadoria", vai: "s_ent" }, { rotulo: "Estoque e produtos", vai: "s0" }, { rotulo: "Menu", vai: "menu" }] },
    s_pausar: { tipo: "msg", texto: ["Produto acabou? **Pause**: em **Produtos** (ou **Estoque**) toque no ⏸ da linha. Ele fica cinza e sai da venda; o estoque e o histórico continuam. Um toque no ▶ volta.", "Dá para pausar um **grupo inteiro** de uma vez: os botões ficam acima da lista de produtos."], vai: "s_pausar2" },
    s_pausar2: { tipo: "botoes", texto: "Quer saber mais?", opcoes: [{ rotulo: "Estoque e produtos", vai: "s0" }, { rotulo: "Voltar às vendas", vai: "v1" }, { rotulo: "Menu", vai: "menu" }] },
    s_cad: { tipo: "msg", texto: ["Em **Você › Produtos**: nome e preço. Se quiser: grupo, estoque mínimo, código de barras, **apelidos** (com o apelido *coca* aparece o Refrigerante), foto ou ícone.", "Marque **botão rápido** ⚡ para um toque gerar o Pix com o preço e baixar 1 do estoque (depois é só tocar em **Rápido**)."], vai: "s_cad2" },
    s_cad2: { tipo: "botoes", texto: "Quer ver na tela?", opcoes: [{ rotulo: "📍 Mostre na tela", vai: "s_cad_tour" }, { rotulo: "Estoque e produtos", vai: "s0" }, { rotulo: "Menu", vai: "menu" }] },
    s_cad_tour: { tipo: "acao", acao: "topico", destino: "produto", texto: "Vou te mostrar na tela. 👇" },
    s_nfe: { tipo: "msg", texto: ["Em **Estoque** há a *Entrada por nota fiscal (XML)*. Use o XML que o fornecedor manda por e-mail ou WhatsApp.", "O arquivo é lido **só neste aparelho**: o app confere se a nota é consistente, liga os itens aos seus produtos e dá a entrada.", "Se a nota trouxer **parcelas** (duplicatas), o app oferece **criar as contas a pagar** já com vencimento e valor, e cadastra o fornecedor pelo CNPJ. Dá para desmarcar.", "Atenção: ele confere a **consistência** da nota, **não** os impostos. Isso é com o contador."], vai: "s0" },
    s_tour: { tipo: "acao", acao: "topico", destino: "estoque", texto: "Vou te mostrar na tela. 👇" },

    /* ---------- 4. PIX, CARTÃO E CONFERIR ---------- */
    p0: { tipo: "botoes", texto: "Dinheiro, Pix e cartão: o que você precisa?", opcoes: [{ rotulo: "Gerar um Pix", vai: "p_pix" }, { rotulo: "Cartão e maquininha", vai: "p_cart" }, { rotulo: "Fechar o dia (conferir)", vai: "p_conf" }, { rotulo: "Resumo, PDF e planilha", vai: "p_res" }, { rotulo: "Voltar ao menu", vai: "menu" }] },
    p_pix: { tipo: "msg", texto: ["Na aba **Pix**: na primeira vez, preencha a **chave Pix** e o nome de quem recebe. Depois informe o valor e toque em gerar: o QR aparece para o cliente pagar.", "Peça para o cliente conferir o **nome do recebedor** na tela do banco antes de confirmar."], vai: "p_pix2" },
    p_pix2: { tipo: "botoes", texto: "E agora?", opcoes: [{ rotulo: "📍 Mostre na tela", vai: "p_pix_tour" }, { rotulo: "Fechar o dia (conferir)", vai: "p_conf" }, { rotulo: "Menu", vai: "menu" }] },
    p_pix_tour: { tipo: "acao", acao: "topico", destino: "pix", texto: "Vou te mostrar na tela. 👇" },
    p_cart: { tipo: "msg", texto: ["O app **não passa o cartão**: a venda no cartão fica registrada aqui e você digita o valor na **maquininha**.", "No fim, **Conferir** compara o relatório da maquininha com as vendas registradas."], vai: "p_conf0" },
    p_conf0: { tipo: "botoes", texto: "Quer ver como conferir?", opcoes: [{ rotulo: "Como conferir", vai: "p_conf" }, { rotulo: "Menu", vai: "menu" }] },
    p_conf: { tipo: "msg", texto: ["Em **Você › Conferir**:", "1️⃣ carregue o relatório da maquininha (arquivo CSV ou TSV);", "2️⃣ se quiser, carregue também o extrato do banco, para conferir os Pix;", "3️⃣ conte o dinheiro da gaveta e digite o valor.", "O resultado mostra, para cartão, Pix e dinheiro, se está certo, se **sobrou** ou se **faltou**. Quando há diferença, ele só aponta onde olhar."], vai: "p_conf2" },
    p_conf2: { tipo: "botoes", texto: "E agora?", opcoes: [{ rotulo: "📍 Mostre na tela", vai: "p_conf_tour" }, { rotulo: "Resumo, PDF e planilha", vai: "p_res" }, { rotulo: "Menu", vai: "menu" }] },
    p_conf_tour: { tipo: "acao", acao: "topico", destino: "conferir", texto: "Vou te mostrar na tela. 👇" },
    p_res: { tipo: "msg", texto: ["O **Resumo** mostra o recebido, o Pix aguardando e as vendas. Dá para gerar **PDF**, baixar **CSV** (planilha) e mandar no **WhatsApp**.", "A florzinha faz isso por você: na busca dela, escreva «fechar o caixa»."], vai: "p_res2" },
    p_res2: { tipo: "botoes", texto: "Quer abrir o Resumo agora?", opcoes: [{ rotulo: "Abrir o Resumo", vai: "p_res_go" }, { rotulo: "Menu", vai: "menu" }] },
    p_res_go: { tipo: "acao", acao: "tela", destino: "resumo", texto: "Abri o Resumo para você.", vai: "mais" },

    /* ---------- 5. CELULAR ↔ PC ---------- */
    pc0: { tipo: "msg", texto: ["Dá para mandar o que o celular **lê** (código de barras ou QR) para o **computador**, onde fica mais fácil dar apelido, cadastrar e dar entrada de estoque."], vai: "pc1" },
    pc1: { tipo: "botoes", texto: "O que você quer saber?", opcoes: [{ rotulo: "📱 Gerar o QR agora", vai: "pc_go" }, { rotulo: "Como ligar o celular ao PC", vai: "pc_qr" }, { rotulo: "Para que serve", vai: "pc_uso" }, { rotulo: "Não aparece nada no PC", vai: "pc_prob" }, { rotulo: "Voltar ao menu", vai: "menu" }] },
    pc_go: { tipo: "acao", acao: "qr", texto: "Gerando o QR…", vai: "pc_go2" },
    pc_go2: { tipo: "botoes", texto: "Depois de ler o QR no celular, ele entra sozinho. Se der problema:", opcoes: [{ rotulo: "📱 Gerar outro QR", vai: "pc_go" }, { rotulo: "Não aparece nada no PC", vai: "pc_prob" }, { rotulo: "Menu", vai: "menu" }] },
    pc_qr: { tipo: "msg", texto: ["1️⃣ Abra o app pelo **endereço do servidor** da festa (não como arquivo).", "2️⃣ No PC, abra a **Página do PC** (em Ajustes › Leituras no PC) e entre com o **mesmo usuário**.", "3️⃣ Clique em **Gerar QR** e leia com a câmera do celular, no mesmo Wi-Fi. O QR vale 2 minutos e só uma vez.", "O celular já entra com o envio ao PC ligado (📤 na barra verde)."], vai: "pc1" },
    pc_uso: { tipo: "msg", texto: ["No PC aparece a **última leitura**. Dali você dá **apelido** ao código (ex.: «bolacha»), cadastra o produto ou dá entrada de estoque, sem digitar no celular.", "Só vai para o servidor da festa e só para os aparelhos do **seu** usuário."], vai: "pc1" },
    pc_prob: { tipo: "msg", texto: ["Confira, na ordem:", "• o app foi aberto pelo **endereço do servidor**, e não como arquivo?", "• o celular e o PC entraram com o **mesmo usuário**?", "• na barra verde está **Enviar ao PC: sim**?", "• estão no **mesmo Wi-Fi**? O firewall do Windows pode bloquear a porta 3344."], vai: "pc_prob2" },
    pc_prob2: { tipo: "botoes", texto: "Resolveu?", opcoes: [{ rotulo: "Resolveu 🎉", vai: "fim" }, { rotulo: "Ainda não", vai: "x0" }, { rotulo: "Menu", vai: "menu" }] },

    /* ---------- CONTAS E FLUXO DE CAIXA ---------- */
    k0: { tipo: "msg", texto: ["A aba **Você › Contas** responde: *vou conseguir pagar o que vence?*", "As contas são do setor e **sincronizam com o servidor da festa**: qualquer aparelho do setor vê as mesmas.", "Você informa o **saldo de hoje**, lança as contas **a pagar** e **a receber** com o vencimento, e o app mostra dia a dia se o caixa aguenta.", "**Cobrança Pix com vencimento** (aba Pix) vira conta a receber **sozinha**, e dá baixa quando você marca a cobrança como recebida. Cobrança sem vencimento não entra, porque sem data não dá para prever."], vai: "k1" },
    k1: { tipo: "botoes", texto: "O que você quer saber?", opcoes: [{ rotulo: "Lançar lendo boleto ou Pix", vai: "k_ler" }, { rotulo: "✍️ Lançar uma conta comigo", vai: "lc0" }, { rotulo: "📒 Criar categoria", vai: "kc0" }, { rotulo: "Como ler o aviso", vai: "k_aviso" }, { rotulo: "Faltou dinheiro: e agora?", vai: "k_planob" }, { rotulo: "Paguei uma conta", vai: "k_paguei" }, { rotulo: "📍 Abrir Contas", vai: "k_go" }, { rotulo: "Voltar ao menu", vai: "menu" }] },
    k_nota: { tipo: "acao", acao: "nota", texto: "Abrindo o leitor: aponte para o **QR da nota fiscal**. Depois toque em *🧾 Nota fiscal* para consultar e lançar a compra. 👇", vai: "k1" },
    k_ler: { tipo: "msg", texto: ["Dá para lançar **sem digitar**: em **Ler códigos**, leia o **boleto** (código de barras) ou o **Pix** do fornecedor e toque em **➕ Criar conta a pagar**.", "O app já preenche o **valor** e o **vencimento** (boleto) ou **quem recebe** (Pix). Você confere e guarda.", "O boleto **não traz o nome** de quem recebe: digite o nome na primeira vez. No **Pix**, o app aprende a chave e reconhece o fornecedor nas próximas.", "Também dá para ler o **QR da nota fiscal (NFC-e)**: o app mostra o emitente e a chave, abre a consulta da SEFAZ e, depois que você resolver o captcha e **copiar a nota**, lê os itens e o total sozinho para **lançar a compra**. O QR traz só a chave, não os itens.", "Se você ler o **mesmo boleto ou Pix** de novo, o app avisa que já foi lançado, para não pagar duas vezes.", "Se o boleto **casa com a parcela de uma nota** (mesmo valor e vencimento), o app oferece **vincular**. Se o valor ou o vencimento forem diferentes, ele **alerta** para você confirmar com o fornecedor antes de pagar."], vai: "k_ler2" },
    k_ler2: { tipo: "botoes", texto: "Quer ler uma nota fiscal agora?", opcoes: [{ rotulo: "🧾 Ler nota fiscal", vai: "k_nota" }, { rotulo: "Voltar", vai: "k1" }] },
    k_lanca: { tipo: "msg", texto: ["Em **Nova conta**: escolha *a pagar* ou *a receber*, descreva (ex.: Aluguel), o valor e o **vencimento**.", "Conta fixa? Marque **Todo mês** (ou toda semana) e ela se repete sozinha. A **categoria** ajuda no relatório de lucro que vem depois."], vai: "k1" },
    k_aviso: { tipo: "msg", texto: ["No topo aparece ✅ se o caixa aguenta, ou ⚠️ com o **dia** e **quanto falta**.", "**Cauteloso** conta só o que você lançou. **Realista** soma uma estimativa de vendas, feita com o seu histórico (precisa de pelo menos 14 dias de vendas).", "É **previsão**, não garantia: venda futura é um palpite."], vai: "k1" },
    k_planob: { tipo: "msg", texto: ["Quando falta, o **Plano B** sugere: combinar novo prazo de uma conta que cobre o buraco, cobrar o que está atrasado a receber, ou quanto vender a mais até aquele dia.", "O app só **sugere**; negociar e decidir é com você."], vai: "k1" },
    k_paguei: { tipo: "msg", texto: ["Toque em **✔ Paguei** (ou **Recebi**) na conta. O app pergunta se deve descontar do saldo: responda *Sim* se o dinheiro ainda não estava no saldo que você digitou.", "Errou? **Desfazer** volta a conta para pendente."], vai: "k1" },
    lc0: { tipo: "pergunta", texto: "Vamos lançar. Descreva a conta (ex.: Aluguel do salão, Conta de luz, Compra de refrigerante):", var: "conta_desc", vai: "lc1" },
    lc1: { tipo: "pergunta", texto: "Qual o valor? (ex.: 1200 ou 89,90)", var: "conta_valor", vai: "lc2" },
    lc2: { tipo: "pergunta", texto: "Vence quando? Escreva *hoje*, *amanhã*, o dia (ex.: 10) ou a data (ex.: 10/12 ou 10/12/2026):", var: "conta_venc", vai: "lc3" },
    lc3: { tipo: "botoes", texto: "É uma conta a pagar ou a receber?", opcoes: [{ rotulo: "A pagar", vai: "lc_p" }, { rotulo: "A receber", vai: "lc_r" }, { rotulo: "Cancelar", vai: "k1" }] },
    lc_p: { tipo: "acao", acao: "conta", destino: "pagar", texto: "Lançando…", vai: "k1" },
    lc_r: { tipo: "acao", acao: "conta", destino: "receber", texto: "Lançando…", vai: "k1" },
    kc0: { tipo: "pergunta", texto: "Qual o nome da nova categoria? (até 24 letras, ex.: Gelo e bebidas, Limpeza)", var: "cat_nome", vai: "kc1" },
    kc1: { tipo: "botoes", texto: "Em que grupo do resultado ela entra?", opcoes: [{ rotulo: "Despesa", vai: "kc_d" }, { rotulo: "Custo das vendas", vai: "kc_c" }, { rotulo: "Receita", vai: "kc_r" }, { rotulo: "Fora do resultado", vai: "kc_f" }, { rotulo: "Cancelar", vai: "k1" }] },
    kc_d: { tipo: "acao", acao: "categoria", destino: "despesa", texto: "Criando…", vai: "k1" },
    kc_c: { tipo: "acao", acao: "categoria", destino: "custo", texto: "Criando…", vai: "k1" },
    kc_r: { tipo: "acao", acao: "categoria", destino: "receita", texto: "Criando…", vai: "k1" },
    kc_f: { tipo: "acao", acao: "categoria", destino: "fora", texto: "Criando…", vai: "k1" },
    dre_go: { tipo: "acao", acao: "tela", destino: "resultado", texto: "Abri o Resultado para você: competência e caixa lado a lado. Preencha o custo dos produtos para o lucro ficar real; o imposto é só estimativa (confirme com o contador).", vai: "mais" },
    k_go: { tipo: "acao", acao: "tela", destino: "contas", texto: "Abri a aba Contas para você.", vai: "mais" },

    /* ---------- 6. INTERNET E ACESSO ---------- */
    c0: { tipo: "botoes", texto: "Internet e acesso: o que você precisa?", opcoes: [{ rotulo: "Caiu a internet", vai: "c_off" }, { rotulo: "Entrar, senha e setor", vai: "c_login" }, { rotulo: "Testar o celular antes da festa", vai: "c_teste" }, { rotulo: "Apareceu «conflito»", vai: "c_conf" }, { rotulo: "Voltar ao menu", vai: "menu" }] },
    c_off: { tipo: "msg", texto: ["Sem internet o app **continua funcionando**: vender, cadastrar e contar estoque não dependem dela.", "Ligado ao servidor da festa, o que você faz fica numa **fila** neste aparelho e a faixa de cima mostra quantos itens estão pendentes. Quando a internet volta, tudo é enviado sozinho, sem duplicar.", "⚠️ Não limpe os dados do navegador enquanto houver pendente. Gerar o QR do Pix funciona sem internet, mas confirmar que o Pix caiu depende do banco."], vai: "c0" },
    c_login: { tipo: "msg", texto: ["Abra o endereço da festa e entre com seu usuário e a **senha provisória**. No primeiro acesso o app obriga a trocar a senha: escolha uma que só você saiba.", "Você enxerga só o **seu setor**; o administrador vê todos. Para sair, use **Sair** na faixa de cima, principalmente em aparelho emprestado."], vai: "c0" },
    c_conf: { tipo: "msg", texto: ["O aviso **⚠ conflito** aparece quando duas pessoas mudaram o **mesmo registro** (um produto, uma conta ou o saldo) e uma delas estava sem internet.", "Ninguém para de trabalhar: **vale o que chegou primeiro** ao servidor, e o outro valor fica guardado. Seu aparelho volta ao valor que está valendo.", "Toque no aviso para ver os dois lados. **As duas pessoas envolvidas votam**: se concordarem, resolve na hora. Se não concordarem, **o administrador escolhe no painel**. Todos os aparelhos seguem a escolha. Venda, estoque e «paguei» não dão conflito: só somam."], vai: "c0" },
    c_teste: { tipo: "msg", texto: ["Em **Ajustes › Autoteste do aparelho** toque em *Rodar autoteste*: ele confere internet, servidor, relógio, armazenamento, voz e câmera. *Testar leitura de comprovante* mede a velocidade neste celular.", "Erros precisam ser resolvidos antes da festa; avisos você lê e decide."], vai: "c_teste2" },
    c_teste2: { tipo: "botoes", texto: "Quer ver na tela?", opcoes: [{ rotulo: "📍 Mostre na tela", vai: "c_teste_tour" }, { rotulo: "Voltar", vai: "c0" }, { rotulo: "Menu", vai: "menu" }] },
    c_teste_tour: { tipo: "acao", acao: "topico", destino: "autoteste", texto: "Vou te mostrar na tela. 👇" },

    /* ---------- FALAR COM O CAIXA ---------- */
    x0: { tipo: "pergunta", texto: "Em uma frase: o que você precisa falar com {caixa_nome}? (não escreva CPF, cartão nem telefone)", var: "motivo", vai: "x1" },
    x1: { tipo: "acao", acao: "caixa", texto: "Olá, {caixa_nome}! Aqui é {nome}. {motivo}", vai: "mais" },
  },
  entradas: [
    { id: "vender", titulo: "Vender no balcão", kw: "venda vender carrinho cobrar cliente finalizar pagamento balcao", passo: "v0" },
    { id: "estorno", titulo: "Desfazer uma venda", kw: "estorno estornar desfazer cancelar venda errada errei", passo: "e0" },
    { id: "estoque", titulo: "Estoque", kw: "estoque entrada contagem contar saldo chegou mercadoria inventario", passo: "s0" },
    { id: "pausar", titulo: "Produto acabou (pausar)", kw: "acabou esgotou pausar sumiu produto cinza", passo: "s_pausar" },
    { id: "cadastrar", titulo: "Cadastrar produto", kw: "cadastrar produto novo preco apelido codigo barras rapido", passo: "s_cad" },
    { id: "nfe", titulo: "Nota fiscal (XML)", kw: "nota fiscal nfe xml fornecedor", passo: "s_nfe" },
    { id: "pix", titulo: "Pix", kw: "pix qr chave cobranca receber", passo: "p_pix" },
    { id: "cartao", titulo: "Cartão e maquininha", kw: "cartao maquininha debito credito", passo: "p_cart" },
    { id: "conferir", titulo: "Conferir e fechar o dia", kw: "conferir conferencia fechar caixa dia diferenca sobra falta gaveta", passo: "p_conf" },
    { id: "resumo", titulo: "Resumo, PDF e planilha", kw: "resumo pdf planilha csv relatorio whatsapp", passo: "p_res" },
    { id: "pc", titulo: "Celular e PC", kw: "pc computador estacao leitura apelido", passo: "pc0" },
    { id: "qr", titulo: "Conectar celular por QR", kw: "conectar parear ligar qr celular pareamento", passo: "pc_go" },
    { id: "internet", titulo: "Sem internet", kw: "internet caiu offline fila sincronizar pendente", passo: "c_off" },
    { id: "conflito", titulo: "Aviso de conflito", kw: "conflito conflitos aviso dois mudaram mesmo registro alterou", passo: "c_conf" },
    { id: "login", titulo: "Entrar e senha", kw: "entrar login senha usuario setor sair trocar", passo: "c_login" },
    { id: "contas", titulo: "Contas e fluxo de caixa", kw: "contas despesa despesas vencimento vencer boleto fluxo caixa saldo suficiente pagar receber aluguel", passo: "k0" },
    { id: "lancarconta", titulo: "Lançar uma conta comigo", kw: "lancar cadastrar conta despesa gasto pagar receber nova anotar", passo: "lc0" },
    { id: "categoria", titulo: "Criar categoria (plano de contas)", kw: "categoria plano contas criar cadastrar nova tipo gasto classificar", passo: "kc0" },
    { id: "resultado", titulo: "Resultado (DRE): quanto sobrou", kw: "resultado dre lucro margem sobrou ganhei perdi custo despesa competencia caixa imposto", passo: "dre_go" },
    { id: "autoteste", titulo: "Testar o celular", kw: "autoteste testar celular aparelho antes festa", passo: "c_teste" },
    { id: "caixa", titulo: "Falar com o caixa", kw: "caixa falar ajuda humano atendente pessoa", passo: "x0" },
  ],
};

/* ---------- estado e ações ---------- */
const cv = { log: [], estado: null, opcoes: [], pergunta: false, busy: false, gen: 0, delay: () => (window.PeppeConversaCfg && PeppeConversaCfg.delay != null ? PeppeConversaCfg.delay : (matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 450)) };
const cvSleep = ms => ms > 0 ? new Promise(r => setTimeout(r, ms)) : Promise.resolve();
function cvVars() {
  const full = (typeof sync !== "undefined" && sync.user && sync.user.name) || "", h = new Date().getHours(), c = cvCaixa();
  return { nome: full || "uma pessoa da equipe", primeiro_nome: (full || "amigo(a)").split(" ")[0], saudacao: h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite", hoje: new Date().toLocaleDateString("pt-BR"), hora: new Date().toTimeString().slice(0, 5), caixa_nome: c.nome };
}
function cvData(txt) {      // «hoje», «amanhã», «10», «10/12», «10/12/2026» → AAAA-MM-DD (ou "")
  const M = CT(), t = C.fzNorm(txt || ""), hoje = M.hojeISO(), h = M.hojeISO().split("-").map(Number);
  if (t === "hoje") return hoje; if (t === "amanha") return M.somaDias(hoje, 1);
  let m = /^(\d{1,2})$/.exec(t); if (m) { let mo = h[1], y = h[0]; if (+m[1] < h[2]) { mo++; if (mo > 12) { mo = 1; y++; } } const x = y + "-" + String(mo).padStart(2, "0") + "-" + String(m[1]).padStart(2, "0"); return M.dataOk(x) ? x : ""; }
  m = /^(\d{1,2}) (\d{1,2})(?: (\d{2,4}))?$/.exec(t) || /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(String(txt || "").trim()); if (!m) return "";
  let y = m[3] ? +m[3] : h[0]; if (y < 100) y += 2000; const x = y + "-" + String(+m[2]).padStart(2, "0") + "-" + String(+m[1]).padStart(2, "0"); return M.dataOk(x) ? x : "";
}
async function cvAcao(s) {
  if (s.acao === "tela") { try { await florGo(s.destino); } catch { /* */ } if (s.texto) cvPush("bot", s.texto); return; }
  if (s.acao === "topico") { if (s.texto) cvPush("bot", s.texto); await cvSleep(Math.min(cv.delay(), 400)); const tp = florTopics().find(x => x.id === s.destino); if (tp) { flor.view = "topic"; florOpenItem(tp); } return; }
  if (s.acao === "qr") { await cvQr(); return; }
  if (s.acao === "nota") { if (s.texto) cvPush("bot", s.texto); if (typeof nfceAtalho === "function") await nfceAtalho(); return; }
  if (s.acao === "categoria") {
    const nome = String(s.vars.cat_nome || "").replace(/\s+/g, " ").trim().slice(0, 24);
    if (!nome) { cvPush("bot", "Não entendi o nome. Tente de novo."); return; }
    if (C.planoLista(store).some(x => C.fzNorm(x.nome) === C.fzNorm(nome))) { cvPush("bot", "Já existe a categoria «" + nome + "»."); return; }
    ctPlanoGarante(); ctDo("plano_set", { item: { id: "pc" + Date.now().toString(36) + Math.random().toString(36).slice(2, 4), nome, grupo: s.destino, ativo: true } });
    cvPush("bot", "Pronto! Criei a categoria **" + nome + "** (" + C.PLANO_GRUPOS[s.destino] + "). Ela já aparece ao lançar contas. Para renomear ou apagar: Contas › 📒 Plano de contas."); try { renderContas(); } catch { /* */ } return;
  }
  if (s.acao === "conta") {
    const M = CT(), v = s.vars, valor = C.moneyParse(String(v.conta_valor || "")), venc = cvData(v.conta_venc), desc = String(v.conta_desc || "").trim();
    if (!(valor > 0)) { cvPush("bot", "Não entendi o valor «" + (v.conta_valor || "") + "». Vamos de novo: toque em *Lançar uma conta comigo*."); return; }
    if (!venc) { cvPush("bot", "Não entendi a data «" + (v.conta_venc || "") + "». Use hoje, amanhã, o dia (10) ou 10/12/2026. Vamos de novo."); return; }
    const cat = C.planoSugere(store, desc, s.destino), r = ctCriaConta({ tipo: s.destino, desc, valor, venc, cat });
    if (r.erros) { cvPush("bot", "Não consegui lançar: " + r.erros[0]); return; }
    cvPush("bot", ["Lancei **" + (s.destino === "pagar" ? "a pagar" : "a receber") + "**: " + r.item.desc + " · " + fmtMoney(r.item.valor) + " · vence " + ctData(r.item.venc) + ".", "Categoria: **" + cat + "**. Se não for essa, toque em 🏷 na conta, em Contas."]); try { renderContas(); } catch { /* */ } return;
  }
  if (s.acao === "caixa") {
    const c = cvCaixa(), msg = s.texto.replace(/\s+/g, " ").trim(), k = C.privacyKinds(msg);
    if (k.length) { cvPush("bot", "Isso parece " + k.join(", ") + ". Por segurança não enviei. Escreva de novo sem esse dado."); return; }
    if (!c.fone) { cvPush("bot", ["Ainda não há WhatsApp do caixa neste aparelho. Peça a quem administra para preencher em **Ajustes › Falar com o caixa**.", "Enquanto isso, esta é a mensagem pronta: «" + msg + "»"]); try { await navigator.clipboard.writeText(msg); cvPush("bot", "Copiei para você colar onde quiser. 📋"); } catch { /* */ } return; }
    if (!(await uiConfirm("Vou abrir o WhatsApp de " + c.nome + " com esta mensagem:\n\n«" + msg + "»\n\nVocê revisa e toca em enviar. Pode continuar?"))) { cvPush("bot", "Tudo bem, não abri nada."); return; }
    const num = c.fone.length <= 11 ? "55" + c.fone : c.fone; cvPush("bot", "Abri o WhatsApp de " + c.nome + ". Falta só você tocar em enviar. 🙂"); window.open("https://wa.me/" + num + "?text=" + encodeURIComponent(msg), "_blank", "noopener");
  }
}
/* QR de pareamento: o mesmo /api/pair da Página do PC (uso único, 2 min). Só funciona com o app aberto pelo servidor e com login. */
async function cvQr(pular) {
  if (location.protocol === "file:") { cvPush("bot", ["Este app foi aberto como **arquivo** (file://): não há servidor, então não dá para conectar.", "Abra pelo endereço do servidor da festa (ex.: http://localhost:3344) e peça de novo."]); return; }
  if (!sync.server) { cvPush("bot", "Não achei o servidor da festa. Abra o app pelo endereço dele e tente de novo."); return; }
  if (!sync.user) { cvPush("bot", "Entre com seu usuário primeiro (faixa de cima) e peça o QR de novo."); return; }
  let r; try { r = await syncApi("POST", "/api/pair", {}); } catch { r = { s: 0 }; }
  if (r.s !== 200) { cvPush("bot", r.s === 401 ? "Sua sessão venceu. Entre de novo e peça o QR." : "Não consegui gerar o QR agora."); return; }
  let ips = netOrdena(r.j.ips.slice()); const h = location.hostname; if (!/^(localhost|127\.|\[)/.test(h) && !ips.includes(h)) ips.unshift(h);
  if (!ips.length) { cvPush("bot", "Não achei o endereço deste PC na rede. Ele está no Wi-Fi ou cabo?"); return; }
  cv.ipi = ((pular ? cv.ipi + 1 : 0)) % ips.length; const ip = ips[cv.ipi];
  const url = "http://" + ip + ":" + r.j.port + "/?parear=" + encodeURIComponent(r.j.code);
  cvPush("bot", "Leia este QR com a **câmera do celular** (no mesmo Wi-Fi do PC). Vale por 2 minutos e só funciona uma vez:");
  cv.log.push({ de: "bot", qr: { url, ip, port: r.j.port, exp: Date.now() + r.j.expiresIn * 1000, outros: ips.length > 1 } }); cvRender();
  if (!cv.qrTimer) cv.qrTimer = setInterval(cvQrTick, 1000);
}
function cvQrTick() {
  const q = [...cv.log].reverse().find(m => m.qr), n = $("cvQrLeft");
  if (!q || !n) { clearInterval(cv.qrTimer); cv.qrTimer = null; return; }
  const left = Math.max(0, Math.round((q.qr.exp - Date.now()) / 1000)); n.textContent = left ? "Vale por mais " + left + " s" : "QR vencido. Peça outro.";
  if (!left) { const c = $("cvQrBox"); if (c) c.style.opacity = ".25"; clearInterval(cv.qrTimer); cv.qrTimer = null; }
}
function cvPush(de, texto) { (Array.isArray(texto) ? texto : [texto]).forEach(t => cv.log.push({ de, texto: t })); cvRender(); }
async function cvSaidas(saidas, g) {
  cv.busy = true; cv.opcoes = []; cv.pergunta = false; cvRender();
  for (const s of saidas) {
    if (g !== cv.gen) return;
    if (s.k === "msg" || s.k === "erro") { cv.digitando = true; cvRender(); await cvSleep(Math.min(900, cv.delay() + s.texto.length * (cv.delay() ? 6 : 0))); if (g !== cv.gen) return; cv.digitando = false; cvPush("bot", s.texto); }
    else if (s.k === "botoes") { cv.digitando = false; cvPush("bot", s.texto); cv.opcoes = s.opcoes; }
    else if (s.k === "pergunta") { cv.digitando = false; cvPush("bot", s.texto); cv.pergunta = true; }
    else if (s.k === "acao") await cvAcao(s);
  }
  cv.digitando = false; cv.busy = false; cvRender();
}
async function cvRoda(r) { cv.estado = r.estado; await cvSaidas(r.saidas, cv.gen); }
async function cvComeca(passo) { cv.gen++; const g = cv.gen; cv.busy = false; if (passo) { const r = PeppeConversaMotor.inicia(CV, passo, cvVars()); cv.estado = r.estado; await cvSaidas(r.saidas, g); } }
async function cvEscolhe(i, rotulo) { if (cv.busy) return; cvPush("eu", rotulo); await cvRoda(PeppeConversaMotor.responde(CV, Object.assign({}, cv.estado, { vars: Object.assign({}, cv.estado.vars, cvVars()) }), i)); }
const CV_STOP = new Set("como dar de do da dos das o a os as um uma uns umas eu me meu minha preciso quero queria posso pode fazer faco para pra por que se na no nas nos em com e ou sei nao onde qual quais isso esse essa aqui ajuda duvida sobre sem tem ter tudo coisa".split(" "));
function cvAcha(txt, soTodas) {          // frase solta: tira as palavras de ligação e vota por palavra (o fuzzyFind exige todas juntas)
  const toks = String(txt).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(t => t.length > 1 && !CV_STOP.has(t));
  if (!toks.length) return null;
  const whole = PeppeConversaMotor.achaEntrada(CV, toks.join(" "), C.fuzzyFind); if (whole || soTodas) return whole;
  const votos = new Map(); toks.forEach(t => { const r = PeppeConversaMotor.achaEntrada(CV, t, C.fuzzyFind); if (r) votos.set(r, (votos.get(r) || 0) + 1); });
  let best = null, n = 0, tie = false; votos.forEach((v, r) => { if (v > n) { best = r; n = v; tie = false; } else if (v === n) tie = true; });
  return best && !tie ? best : null;
}
/* Sugestões enquanto digita: até 4 assuntos cujas palavras COMEÇAM como o que foi digitado («ca» → Caixa, Cartão…). Só no aparelho; some quando a conversa está esperando uma resposta digitada. */
const cvNorm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
function cvSugestoes(txt) {
  const q = cvNorm(txt).filter(t => !CV_STOP.has(t)); if (!q.length || q.join("").length < 2) return [];
  return (CV.entradas || []).map((e, i) => { const ws = cvNorm(e.titulo + " " + e.kw), ok = q.every(t => ws.some(w => w.startsWith(t))); const tit = cvNorm(e.titulo); const bonus = q.filter(t => tit.some(w => w.startsWith(t))).length; return ok ? { e, sc: bonus * 10 - i * 0.01 } : null; }).filter(Boolean).sort((a, b) => b.sc - a.sc).slice(0, 4).map(x => x.e);
}
function cvSugRender(txt) {
  const box = $("cvSug"); if (!box) return; box.replaceChildren(); if (cv.pergunta || cv.busy) return;
  cvSugestoes(txt).forEach(e => box.append(el("button", { class: "cv-chip cv-sug", type: "button", text: e.titulo, onclick: () => { const i = $("cvIn"); if (i) i.value = ""; box.replaceChildren(); cvPush("eu", e.titulo); cvRoda(PeppeConversaMotor.inicia(CV, e.passo, Object.assign({}, cv.estado ? cv.estado.vars : {}, cvVars()))); } })));
}
async function cvTexto(txt) {
  txt = String(txt || "").replace(/\s+/g, " ").trim(); if (!txt || cv.busy) return; cvPush("eu", txt);
  if (cv.pergunta && cv.estado && cv.estado.espera && cv.estado.espera.tipo === "texto") { await cvRoda(PeppeConversaMotor.responde(CV, cv.estado, txt)); return; }
  let en = cvAcha(txt, true), cmd = typeof cbWorthy === "function" && cbWorthy(txt) && (cerebro.rank(txt).length || cerebro.negada(txt));
  if (!en && !cmd) en = cvAcha(txt);
  if (en) { const r = PeppeConversaMotor.inicia(CV, en.passo, Object.assign({}, cv.estado ? cv.estado.vars : {}, cvVars())); await cvRoda(r); return; }
  if (cmd) {     // comando («quanto vendi hoje», «acabou a coca»): o cérebro responde aqui mesmo
    flor.ans = ""; const antes = flor.view; await cerebro.handle(txt); flor.view = antes; const a = flor.ans; flor.ans = ""; if (a) cvPush("bot", a.split("\n")); cvRender(); return;
  }
  if (typeof cbMiss === "function") cbMiss(txt);
  await cvRoda(PeppeConversaMotor.inicia(CV, "nao", cvVars()));
}

/* ---------- tela (balões) ---------- */
function cvRich(t) { const f = document.createDocumentFragment(); String(t).split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).forEach(p => { if (!p) return; if (p.startsWith("**")) f.append(el("b", { text: p.slice(2, -2) })); else if (p.startsWith("*") && p.length > 2) f.append(el("i", { text: p.slice(1, -1) })); else f.append(document.createTextNode(p)); }); return f; }
function cvNova() { cv.log = []; cv.opcoes = []; cvComeca("menu"); }
function cvRender() {
  if (flor.view !== "chat") return; const body = $("florBody"); if (!body) return; body.replaceChildren();
  $("florPanel").classList.add("chat"); $("florMax").classList.remove("hidden"); $("florClean").classList.remove("hidden");
  const logEl = el("div", { class: "cv-log", role: "log", "aria-live": "polite", "aria-label": "Conversa com a florzinha" });
  const ultimoQr = [...cv.log].reverse().find(m => m.qr);
  cv.log.forEach(m => {
    const b = el("div", { class: "cv-b cv-" + m.de });
    if (m.qr) {
      b.classList.add("cv-qr"); if (m !== ultimoQr) b.append(el("p", { class: "hint", text: "(QR antigo, já substituído)" }));
      else { const box = el("div", { id: "cvQrBox", style: "display:inline-block;background:#fff;padding:8px;border-radius:8px" }); try { new QRCode(box, { text: m.qr.url, width: 190, height: 190, correctLevel: QRCode.CorrectLevel.M }); } catch { box.textContent = "Não consegui desenhar o QR."; }
        b.append(box, el("p", { class: "hint", style: "word-break:break-all", text: m.qr.url.replace(/\?parear=.*/, "") }), el("p", { class: "hint", id: "cvQrLeft", text: "Vale por mais " + Math.max(0, Math.round((m.qr.exp - Date.now()) / 1000)) + " s" }));
        if (m.qr.outros) b.append(el("button", { class: "small", type: "button", text: "Tentar outro endereço do PC", onclick: () => cvQr(true) })); }
    } else b.append(cvRich(m.texto));
    logEl.append(b);
  });
  if (cv.digitando) logEl.append(el("div", { class: "cv-b cv-bot cv-typing", "aria-label": "digitando", text: "● ● ●" }));
  body.append(logEl); const foot = el("div", { class: "cv-foot" });
  if (cv.opcoes.length) foot.append(el("div", { class: "cv-chips cv-opts" }, ...cv.opcoes.map(o => el("button", { class: "cv-chip", type: "button", text: o.rotulo, onclick: () => cvEscolhe(o.i, o.rotulo) }))));
  const inp = el("input", { type: "text", id: "cvIn", maxlength: "200", autocomplete: "off", placeholder: cv.pergunta ? "Escreva aqui…" : "Escreva sua dúvida…", "aria-label": "Mensagem para a florzinha" });
  const send = () => { const v = inp.value; inp.value = ""; cvSugRender(""); cvTexto(v); };
  inp.oninput = () => cvSugRender(inp.value);
  inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); send(); } };
  foot.append(el("div", { id: "cvSug", class: "cv-chips", "aria-label": "Sugestões" }), el("div", { class: "cv-in" }, inp, el("button", { class: "small primary", type: "button", text: "➤", "aria-label": "Enviar", onclick: send }))); body.append(foot);
  logEl.scrollTop = logEl.scrollHeight; body.scrollTop = body.scrollHeight;
}
function cvAbrir() { flor.view = "chat"; $("florBack").classList.remove("hidden"); $("florQ").classList.add("hidden"); if (!cv.log.length) cvComeca("menu"); else cvRender(); setTimeout(() => { const i = $("cvIn"); if (i) i.focus(); }, 60); }

/* ---------- Ajustes: «Falar com o caixa» ---------- */
PeppeGuard.step("conversa#1", () => {
  const n = $("setCaixaNome"), f = $("setCaixaFone"); if (!n || !f) return; const c = jget(CV_CAIXA, {}); n.value = c.nome || ""; f.value = c.fone || "";
  const save = () => jset(CV_CAIXA, { nome: n.value.trim().slice(0, 30), fone: f.value.replace(/\D/g, "").slice(0, 15) });
  n.oninput = save; f.oninput = save;
});
