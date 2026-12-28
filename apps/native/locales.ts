// What iPhone, iPad and Apple TV ask in their own prompts, in the app's languages (English is in app.config.ts). Having
// them also tells the system and the App Store which languages the app speaks.
const ask = (network: string, photos: string, microphone: string, speech: string) => ({
  ios: {
    NSLocalNetworkUsageDescription: network,
    NSPhotoLibraryUsageDescription: photos,
    NSMicrophoneUsageDescription: microphone,
    NSSpeechRecognitionUsageDescription: speech,
  },
});

export const locales = {
  it: ask(
    'MonkTV raggiunge i server della tua rete di casa, come Jellyfin.',
    'MonkTV apre le tue foto solo per l’immagine del profilo che scegli.',
    'MonkTV ascolta il microfono solo mentre cerchi con la voce.',
    'MonkTV trasforma ciò che dici nel testo della ricerca.',
  ),
  fr: ask(
    'MonkTV se connecte aux serveurs de votre réseau local, comme Jellyfin.',
    'MonkTV ouvre vos photos uniquement pour l’image de profil que vous choisissez.',
    'MonkTV écoute le micro uniquement pendant une recherche vocale.',
    'MonkTV transforme ce que vous dites en texte de recherche.',
  ),
  es: ask(
    'MonkTV se conecta a los servidores de tu red doméstica, como Jellyfin.',
    'MonkTV abre tus fotos solo para la imagen de perfil que elijas.',
    'MonkTV escucha el micrófono solo mientras buscas por voz.',
    'MonkTV convierte lo que dices en el texto de la búsqueda.',
  ),
  de: ask(
    'MonkTV erreicht Server in deinem Heimnetz, zum Beispiel Jellyfin.',
    'MonkTV öffnet deine Fotos nur für das Profilbild, das du auswählst.',
    'MonkTV hört das Mikrofon nur während der Sprachsuche.',
    'MonkTV macht aus dem Gesagten den Text deiner Suche.',
  ),
  'pt-BR': ask(
    'O MonkTV acessa servidores da sua rede doméstica, como o Jellyfin.',
    'O MonkTV abre suas fotos só para a imagem de perfil que você escolher.',
    'O MonkTV ouve o microfone só durante a busca por voz.',
    'O MonkTV transforma o que você diz no texto da busca.',
  ),
  'zh-Hans': ask(
    'MonkTV 会连接你家庭网络中的服务器，例如 Jellyfin。',
    'MonkTV 仅在你选择头像时打开照片。',
    'MonkTV 仅在你使用语音搜索时使用麦克风。',
    'MonkTV 会把你说的话转换为搜索文字。',
  ),
  ja: ask(
    'MonkTVは、Jellyfinなどホームネットワーク内のサーバーに接続します。',
    'MonkTVは、プロフィール画像を選ぶときだけ写真を開きます。',
    'MonkTVは、音声検索の間だけマイクを使います。',
    'MonkTVは、話した内容を検索の文字に変換します。',
  ),
  ko: ask(
    'MonkTV는 Jellyfin 등 홈 네트워크의 서버에 연결합니다.',
    'MonkTV는 프로필 사진을 고를 때만 사진을 엽니다.',
    'MonkTV는 음성으로 검색하는 동안에만 마이크를 사용합니다.',
    'MonkTV는 말한 내용을 검색어로 바꿉니다.',
  ),
};
