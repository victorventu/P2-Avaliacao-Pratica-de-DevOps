# Cadastro de Livros — Avaliação Prática de DevOps (Prova B)

Aplicação distribuída em duas máquinas virtuais, com infraestrutura automatizada (OpenTofu + cloud-init), implantação automatizada (Ansible) e serviços executados em contêineres Docker (Nginx, Node.js e MySQL).

## Integrantes do grupo

| Nome completo | RA |
|---|---|
| Gabriel Marcos Freire | 23000669 |
| Luis Eduardo Leme | 23000607 |
| Victor Venturini Neto | 23001159 |

## Arquitetura

```
 Navegador ──HTTP──▶ VM1 (devops-1)            VM2 (devops-2)
                     192.168.122.71            192.168.122.10
                     Docker: Nginx + HTML ──HTTP──▶ Docker: API Node.js (porta 3000)
                                                    Docker: MySQL 8 (volume persistente)
```

| VM | Nome | IP | Serviços (Docker) |
|----|------|----|-------------------|
| VM1 | devops-1 | 192.168.122.71 | Nginx + página HTML (porta 80) |
| VM2 | devops-2 | 192.168.122.10 | API Node.js (porta 3000) + MySQL 8 |

- **OpenTofu** (`iac/main.tf`) provisiona as duas VMs (KVM/libvirt) com IP fixo.
- **cloud-init** (`iac/cloud_init.cfg`) cria o usuário `ubuntu`, instala a chave SSH, o Docker, o Docker Compose e o Python.
- **Ansible** (`ansible/inventory` e `ansible/playbook.yml`) copia os arquivos e sobe os contêineres nas duas VMs.

## Estrutura do repositório

```
avaliacao/
├── ansible/
│   ├── inventory
│   └── playbook.yml
├── iac/
│   ├── cloud_init.cfg
│   └── main.tf
├── app/
│   ├── Dockerfile
│   ├── index.html
│   └── config.js
├── api/
│   ├── Dockerfile
│   ├── docker-compose.yml
│   ├── package.json
│   └── server.js
└── README.md
```

## Funcionalidades

- **Formulário (VM1):** título (texto), autor (texto), preço (decimal) e quantidade em estoque (inteiro).
- **Link "Listar todos os livros" (VM1):** consulta a API e exibe os registros em uma tabela.
- **API REST (VM2):**
  - `POST /livro` — recebe os quatro campos (com validação) e grava no MySQL.
  - `GET /livros` — retorna todos os livros cadastrados em JSON.
- **Persistência:** os dados ficam no MySQL, em volume Docker; nada é fixo nem mantido apenas em memória.
- **CORS:** a API permite somente a origem `http://192.168.122.71`, com os métodos `GET`, `POST` e `OPTIONS` (preflight). O cadastro e a listagem funcionam no navegador sem desativar nenhum mecanismo de segurança.

## Pré-requisitos (máquina host)

Testado em Linux Mint (base Ubuntu 24.04), com OpenTofu 1.13.9 e provider `dmacvicar/libvirt` 0.8.3.

```bash
sudo apt update
sudo apt install -y qemu-kvm libvirt-daemon-system libvirt-clients ansible unzip wget jq
sudo snap install --classic opentofu     # ou veja https://opentofu.org/docs/intro/install
sudo usermod -aG libvirt $USER           # depois, faça logout e login
```

Confirme que a rede padrão do libvirt (192.168.122.0/24) está ativa:

```bash
virsh net-list --all
virsh net-start default        # se estiver inativa
virsh net-autostart default
```

Tenha uma chave SSH (`~/.ssh/id_rsa` e `~/.ssh/id_rsa.pub`):

```bash
ls ~/.ssh/id_rsa.pub || ssh-keygen -t rsa -b 4096
```

Baixe a imagem do Ubuntu 24.04 (cloud image):

```bash
sudo wget -O /var/lib/libvirt/images/noble-server-cloudimg-amd64.img \
  https://cloud-images.ubuntu.com/noble/current/noble-server-cloudimg-amd64.img
```

## Como executar

### 1. Provisionar as VMs (OpenTofu)

```bash
cd iac
tofu init
tofu apply
```

Se a imagem estiver em outro caminho: `tofu apply -var base_image=/caminho/da/imagem.img`.

### 2. Aguardar o cloud-init

O cloud-init leva de 2 a 3 minutos para instalar o Docker. Verifique nas duas VMs:

```bash
ssh ubuntu@192.168.122.71 "cloud-init status --wait; docker --version"
ssh ubuntu@192.168.122.10 "cloud-init status --wait; docker --version"
```

### 3. Implantar os serviços (Ansible)

```bash
cd ../ansible
ansible -i inventory all -m ping
ansible-playbook -i inventory playbook.yml
```

O playbook sobe a API e o MySQL na VM2 e o Nginx com o HTML na VM1, e ao final testa se os dois respondem.

## Endereço de acesso

- **Aplicação web:** http://192.168.122.71
- **API:** http://192.168.122.10:3000/livros

> Acesse a aplicação exatamente por `http://192.168.122.71`, pois é a origem liberada no CORS da API.

## Como testar

### Pelo navegador

1. Abra http://192.168.122.71.
2. Preencha o formulário e clique em **Cadastrar**.
3. Clique em **Listar todos os livros** para ver os registros vindos da API.

### Pelo terminal

```bash
curl -s http://192.168.122.10:3000/livros

curl -s -X POST http://192.168.122.10:3000/livro \
  -H "Content-Type: application/json" \
  -d '{"titulo":"Dom Casmurro","autor":"Machado de Assis","preco":39.90,"estoque":10}'

curl -s http://192.168.122.10:3000/livros
```

### Verificar a persistência no MySQL

```bash
ssh ubuntu@192.168.122.10 \
  "docker exec livraria-db mysql -ulivraria -plivraria123 livraria -e 'SELECT * FROM livros;'"
```

### Verificar o CORS (preflight)

```bash
curl -s -i -X OPTIONS http://192.168.122.10:3000/livro \
  -H "Origin: http://192.168.122.71" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: Content-Type"
```

A resposta deve conter `Access-Control-Allow-Origin: http://192.168.122.71` e `Access-Control-Allow-Methods: GET,POST,OPTIONS`.

## Observações técnicas

- **CPU das VMs:** o MySQL 8 exige instruções de CPU (nível x86-64-v2) que o modelo padrão do QEMU (`qemu64`) não oferece, e o contêiner entra em loop com o erro `CPU does not support x86-64-v2`. Por isso as VMs usam `cpu { mode = "host-passthrough" }` no `main.tf`.
- **Permissão do QEMU (AppArmor):** em algumas máquinas, o QEMU recebe `Permission denied` ao abrir a imagem base. Nesse caso, defina `security_driver = "none"` em `/etc/libvirt/qemu.conf` e reinicie o `libvirtd` (`sudo systemctl restart libvirtd`).
- **Reimplantar:** o playbook é idempotente; basta executar `ansible-playbook -i inventory playbook.yml` novamente após alterar qualquer arquivo da aplicação.
- **Recriar tudo do zero:** `cd iac && tofu destroy` e depois `tofu apply`.