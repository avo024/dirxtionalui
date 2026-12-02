import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { TwoStepSetup } from "@/components/auth/TwoStepSetup";
import { useToast } from "@/hooks/use-toast";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TwoStepSignInModal({ open, onOpenChange }: Props) {
  const { toast } = useToast();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="sr-only">Two-step sign-in</DialogTitle>
          <DialogDescription className="sr-only">Choose how you get your sign-in code.</DialogDescription>
        </DialogHeader>
        {open && (
          <TwoStepSetup
            variant="settings"
            onDone={(method) => {
              toast({
                title:
                  method === "TOTP"
                    ? "Sign-in codes will now come from your authenticator app."
                    : "Sign-in codes will now come by text message.",
              });
              onOpenChange(false);
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
