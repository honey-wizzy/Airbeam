import { LanguageCode } from './types';

export interface Translations {
  nav: {
    home: string;
    send: string;
    receive: string;
    transfers: string;
    devices: string;
    settings: string;
    primaryCta: string;
  };
  hero: {
    eyebrow: string;
    title: string;
    subtitle: string;
    sendBtn: string;
    receiveBtn: string;
    dropHint: string;
    dropSub: string;
  };
  sections: {
    recentTitle: string;
    recentEmpty: string;
    supportedTitle: string;
    featuresTitle: string;
    securityTitle: string;
    faqTitle: string;
  };
  send: {
    title: string;
    subtitle: string;
    addFiles: string;
    addFolder: string;
    generateCode: string;
    uploadLink: string;
    waitingPeer: string;
    codeLabel: string;
    copyCode: string;
    copyLink: string;
    qrTitle: string;
    cancel: string;
    clearAll: string;
  };
  receive: {
    title: string;
    subtitle: string;
    codePlaceholder: string;
    lookupBtn: string;
    scanQrBtn: string;
    acceptBtn: string;
    declineBtn: string;
    downloadAllZip: string;
  };
  transfers: {
    title: string;
    all: string;
    active: string;
    completed: string;
    failed: string;
  };
  common: {
    darkMode: string;
    lightMode: string;
    language: string;
    installApp: string;
  };
}

export const LANGUAGES: { code: LanguageCode; label: string }[] = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'pt', label: 'Português' },
];

export const TRANSLATIONS: Record<LanguageCode, Translations> = {
  en: {
    nav: {
      home: 'Home',
      send: 'Send',
      receive: 'Receive',
      transfers: 'Transfers',
      devices: 'Devices',
      settings: 'Settings',
      primaryCta: 'Send Files',
    },
    hero: {
      eyebrow: 'Peer-to-peer and encrypted relay',
      title: 'Send files straight to any screen, anywhere.',
      subtitle: 'Combine instant nearby device pairing with six-digit transfer codes, QR scanning, and automatic relay backup. No account required.',
      sendBtn: 'Send File',
      receiveBtn: 'Receive File',
      dropHint: 'Drop files or a folder here to start sending',
      dropSub: 'Images, videos, documents, audio, ZIP archives, and whole folders.',
    },
    sections: {
      recentTitle: 'Recent Transfers',
      recentEmpty: 'Your completed and active transfers will appear here.',
      supportedTitle: 'Supported Formats',
      featuresTitle: 'Built for everyday speed',
      securityTitle: 'Private by default',
      faqTitle: 'Frequently asked questions',
    },
    send: {
      title: 'Send Files',
      subtitle: 'Select files or a folder, then share the six-digit code, QR code, or link.',
      addFiles: 'Add Files',
      addFolder: 'Add Folder',
      generateCode: 'Create Transfer Code',
      uploadLink: 'Upload for Link Share',
      waitingPeer: 'Waiting for receiver to enter code or scan QR',
      codeLabel: 'Six-digit transfer code',
      copyCode: 'Copy code',
      copyLink: 'Copy link',
      qrTitle: 'Scan with another device',
      cancel: 'Cancel Transfer',
      clearAll: 'Clear Queue',
    },
    receive: {
      title: 'Receive Files',
      subtitle: 'Enter the six-digit code, scan a QR code, or paste a shared transfer link.',
      codePlaceholder: '000000',
      lookupBtn: 'Find Transfer',
      scanQrBtn: 'Scan QR Code',
      acceptBtn: 'Accept & Receive',
      declineBtn: 'Decline',
      downloadAllZip: 'Download All as ZIP',
    },
    transfers: {
      title: 'Transfer Manager',
      all: 'All',
      active: 'Active',
      completed: 'Completed',
      failed: 'Failed',
    },
    common: {
      darkMode: 'Dark Mode',
      lightMode: 'Light Mode',
      language: 'Language',
      installApp: 'Install App',
    },
  },
  es: {
    nav: {
      home: 'Inicio',
      send: 'Enviar',
      receive: 'Recibir',
      transfers: 'Transferencias',
      devices: 'Dispositivos',
      settings: 'Ajustes',
      primaryCta: 'Enviar',
    },
    hero: {
      eyebrow: 'Peer-to-peer y retransmisión cifrada',
      title: 'Envía archivos directo a cualquier pantalla.',
      subtitle: 'Combina conexión cercana instantánea con códigos de seis dígitos, escaneo QR y respaldo seguro. Sin necesidad de cuenta.',
      sendBtn: 'Enviar Archivo',
      receiveBtn: 'Recibir Archivo',
      dropHint: 'Arrastra archivos o una carpeta para empezar',
      dropSub: 'Imágenes, videos, documentos, audio, archivos ZIP y carpetas.',
    },
    sections: {
      recentTitle: 'Transferencias Recientes',
      recentEmpty: 'Tus transferencias activas y completadas aparecerán aquí.',
      supportedTitle: 'Formatos Soportados',
      featuresTitle: 'Diseñado para la velocidad diaria',
      securityTitle: 'Privado por defecto',
      faqTitle: 'Preguntas frecuentes',
    },
    send: {
      title: 'Enviar Archivos',
      subtitle: 'Selecciona archivos o una carpeta y comparte el código, QR o enlace.',
      addFiles: 'Agregar Archivos',
      addFolder: 'Agregar Carpeta',
      generateCode: 'Generar Código',
      uploadLink: 'Subir para Enlace',
      waitingPeer: 'Esperando al destinatario',
      codeLabel: 'Código de seis dígitos',
      copyCode: 'Copiar código',
      copyLink: 'Copiar enlace',
      qrTitle: 'Escanea desde otro dispositivo',
      cancel: 'Cancelar',
      clearAll: 'Limpiar Cola',
    },
    receive: {
      title: 'Recibir Archivos',
      subtitle: 'Introduce el código de seis dígitos, escanea un QR o pega el enlace.',
      codePlaceholder: '000000',
      lookupBtn: 'Buscar',
      scanQrBtn: 'Escanear QR',
      acceptBtn: 'Aceptar y Recibir',
      declineBtn: 'Rechazar',
      downloadAllZip: 'Descargar Todo en ZIP',
    },
    transfers: {
      title: 'Gestor de Transferencias',
      all: 'Todas',
      active: 'Activas',
      completed: 'Completadas',
      failed: 'Fallidas',
    },
    common: {
      darkMode: 'Modo Oscuro',
      lightMode: 'Modo Claro',
      language: 'Idioma',
      installApp: 'Instalar App',
    },
  },
  fr: {
    nav: {
      home: 'Accueil',
      send: 'Envoyer',
      receive: 'Recevoir',
      transfers: 'Transferts',
      devices: 'Appareils',
      settings: 'Réglages',
      primaryCta: 'Envoyer',
    },
    hero: {
      eyebrow: 'Pair-à-pair et relais chiffré',
      title: 'Envoyez vos fichiers vers n’importe quel écran.',
      subtitle: 'Associez le partage direct entre appareils aux codes à six chiffres, au scan QR et au relais de secours. Sans inscription.',
      sendBtn: 'Envoyer un Fichier',
      receiveBtn: 'Recevoir un Fichier',
      dropHint: 'Déposez des fichiers ou un dossier ici',
      dropSub: 'Images, vidéos, documents, audio, archives ZIP et dossiers.',
    },
    sections: {
      recentTitle: 'Transferts Récents',
      recentEmpty: 'Vos transferts actifs et terminés apparaîtront ici.',
      supportedTitle: 'Formats Pris en Charge',
      featuresTitle: 'Pensé pour la rapidité',
      securityTitle: 'Confidentiel par défaut',
      faqTitle: 'Questions fréquentes',
    },
    send: {
      title: 'Envoyer des Fichiers',
      subtitle: 'Choisissez des fichiers ou un dossier puis partagez le code, le QR ou le lien.',
      addFiles: 'Ajouter des Fichiers',
      addFolder: 'Ajouter un Dossier',
      generateCode: 'Créer un Code',
      uploadLink: 'Envoyer par Lien',
      waitingPeer: 'En attente du destinataire',
      codeLabel: 'Code de transfert à six chiffres',
      copyCode: 'Copier le code',
      copyLink: 'Copier le lien',
      qrTitle: 'Scanner avec un autre appareil',
      cancel: 'Annuler',
      clearAll: 'Vider la Liste',
    },
    receive: {
      title: 'Recevoir des Fichiers',
      subtitle: 'Saisissez le code à six chiffres, scannez un QR ou collez un lien.',
      codePlaceholder: '000000',
      lookupBtn: 'Rechercher',
      scanQrBtn: 'Scanner QR',
      acceptBtn: 'Accepter et Recevoir',
      declineBtn: 'Refuser',
      downloadAllZip: 'Tout Télécharger en ZIP',
    },
    transfers: {
      title: 'Gestion des Transferts',
      all: 'Tous',
      active: 'Actifs',
      completed: 'Terminés',
      failed: 'Échoués',
    },
    common: {
      darkMode: 'Mode Sombre',
      lightMode: 'Mode Clair',
      language: 'Langue',
      installApp: 'Installer',
    },
  },
  de: {
    nav: {
      home: 'Start',
      send: 'Senden',
      receive: 'Empfangen',
      transfers: 'Transfers',
      devices: 'Geräte',
      settings: 'Optionen',
      primaryCta: 'Dateien senden',
    },
    hero: {
      eyebrow: 'Peer-to-Peer und verschlüsseltes Relay',
      title: 'Dateien direkt an jeden Bildschirm senden.',
      subtitle: 'Verbindet sofortiges Gerätekoppeln mit sechsstelligen Codes, QR-Scan und sicherem Relay-Backup. Ohne Konto.',
      sendBtn: 'Datei senden',
      receiveBtn: 'Datei empfangen',
      dropHint: 'Dateien oder Ordner hier ablegen',
      dropSub: 'Bilder, Videos, Dokumente, Audio, ZIP-Archive und Ordner.',
    },
    sections: {
      recentTitle: 'Letzte Transfers',
      recentEmpty: 'Aktive und abgeschlossene Transfers erscheinen hier.',
      supportedTitle: 'Unterstützte Formate',
      featuresTitle: 'Entwickelt für Tempo im Alltag',
      securityTitle: 'Standardmäßig privat',
      faqTitle: 'Häufige Fragen',
    },
    send: {
      title: 'Dateien senden',
      subtitle: 'Wählen Sie Dateien oder Ordner und teilen Sie Code, QR oder Link.',
      addFiles: 'Dateien hinzufügen',
      addFolder: 'Ordner hinzufügen',
      generateCode: 'Transfercode erstellen',
      uploadLink: 'Für Link hochladen',
      waitingPeer: 'Wartet auf Empfänger',
      codeLabel: 'Sechsstelliger Transfercode',
      copyCode: 'Code kopieren',
      copyLink: 'Link kopieren',
      qrTitle: 'Mit anderem Gerät scannen',
      cancel: 'Abbrechen',
      clearAll: 'Liste leeren',
    },
    receive: {
      title: 'Dateien empfangen',
      subtitle: 'Code eingeben, QR-Code scannen oder Transferlink einfügen.',
      codePlaceholder: '000000',
      lookupBtn: 'Suchen',
      scanQrBtn: 'QR scannen',
      acceptBtn: 'Annehmen',
      declineBtn: 'Ablehnen',
      downloadAllZip: 'Alles als ZIP laden',
    },
    transfers: {
      title: 'Transferverwaltung',
      all: 'Alle',
      active: 'Aktiv',
      completed: 'Fertig',
      failed: 'Fehlgeschlagen',
    },
    common: {
      darkMode: 'Dunkelmodus',
      lightMode: 'Hellmodus',
      language: 'Sprache',
      installApp: 'App installieren',
    },
  },
  pt: {
    nav: {
      home: 'Início',
      send: 'Enviar',
      receive: 'Receber',
      transfers: 'Transferências',
      devices: 'Dispositivos',
      settings: 'Ajustes',
      primaryCta: 'Enviar',
    },
    hero: {
      eyebrow: 'Ponto a ponto e retransmissão criptografada',
      title: 'Envie arquivos direto para qualquer tela.',
      subtitle: 'Combine pareamento local rápido com códigos de seis dígitos, QR code e backup seguro. Sem precisar de conta.',
      sendBtn: 'Enviar Arquivo',
      receiveBtn: 'Receber Arquivo',
      dropHint: 'Solte arquivos ou uma pasta aqui',
      dropSub: 'Imagens, vídeos, documentos, áudio, ZIP e pastas completas.',
    },
    sections: {
      recentTitle: 'Transferências Recentes',
      recentEmpty: 'Suas transferências ativas e concluídas aparecerão aqui.',
      supportedTitle: 'Formatos Suportados',
      featuresTitle: 'Feito para velocidade real',
      securityTitle: 'Privado por padrão',
      faqTitle: 'Perguntas frequentes',
    },
    send: {
      title: 'Enviar Arquivos',
      subtitle: 'Escolha arquivos ou uma pasta e compartilhe o código, QR ou link.',
      addFiles: 'Adicionar Arquivos',
      addFolder: 'Adicionar Pasta',
      generateCode: 'Gerar Código',
      uploadLink: 'Enviar por Link',
      waitingPeer: 'Aguardando destinatário',
      codeLabel: 'Código de seis dígitos',
      copyCode: 'Copiar código',
      copyLink: 'Copiar link',
      qrTitle: 'Escaneie em outro dispositivo',
      cancel: 'Cancelar',
      clearAll: 'Limpar Fila',
    },
    receive: {
      title: 'Receber Arquivos',
      subtitle: 'Digite o código de seis dígitos, escaneie um QR ou cole o link.',
      codePlaceholder: '000000',
      lookupBtn: 'Buscar',
      scanQrBtn: 'Escanear QR',
      acceptBtn: 'Aceitar e Receber',
      declineBtn: 'Recusar',
      downloadAllZip: 'Baixar Tudo em ZIP',
    },
    transfers: {
      title: 'Gerenciador',
      all: 'Todas',
      active: 'Ativas',
      completed: 'Concluídas',
      failed: 'Falhas',
    },
    common: {
      darkMode: 'Modo Escuro',
      lightMode: 'Modo Claro',
      language: 'Idioma',
      installApp: 'Instalar App',
    },
  },
};
