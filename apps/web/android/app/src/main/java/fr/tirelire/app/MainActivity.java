package fr.tirelire.app;

import com.getcapacitor.BridgeActivity;
import java.net.CookieHandler;

public class MainActivity extends BridgeActivity {

    /**
     * Les appels faits par Android ne portent ni ne gardent aucun cookie (#1004, D109). Capacitor leur donne ceux de la
     * page dès qu'il démarre, réglage de ses cookies ou non : ils se retirent aussitôt après.
     */
    @Override
    protected void load() {
        super.load();
        CookieHandler.setDefault(null);
    }
}
